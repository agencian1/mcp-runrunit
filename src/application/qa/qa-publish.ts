import fs from 'node:fs';
import path from 'node:path';
import type { Octokit } from '@octokit/rest';
import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import {
  commitFilesToBranch,
  createOctokit,
  createPullRequestComment,
  type ShareFileEntry,
} from '../../adapters/driven/github.js';
import { detectGitRepoFromProjectRoot } from '../git-repo-detect.js';
import { readGithubShareConfig } from '../../adapters/driven/github.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';
import {
  errorMessage,
  prCommentImageUrl,
  prNumberFromUrl,
  readSteps,
  rejected,
  renderQaReport,
  requireProjectRoot,
  reportPath,
  resolvePrintPath,
} from './shared.js';

const SKILL = 'qa-publish';
const QA_BRANCH_PREFIX = 'qa/';

export type QaPublishInput = {
  projectRoot?: string;
  taskId?: string;
  approved?: boolean;
};

export async function qaPublish(
  input: QaPublishInput,
  git: GitWorkspacePort,
): Promise<WorkflowPlan> {
  const root = requireProjectRoot(input.projectRoot);
  if (!root) {
    return rejected(SKILL, 'project_root é obrigatório.');
  }

  const taskNumber = resolveTaskNumber(input.taskId, git, root);
  if (!taskNumber) {
    return rejected(SKILL, 'Informe task_id ou esteja numa branch task_[número].');
  }

  const branch = taskBranchName(taskNumber);
  const currentBranch = git.currentBranch(root);
  if (currentBranch !== branch) {
    return rejected(
      SKILL,
      `A branch atual é ${currentBranch ?? '(desconhecida)'}. Use a branch ${branch}.`,
    );
  }

  const record = readSteps(root, taskNumber);
  if (!record) {
    return rejected(
      SKILL,
      `Nenhum registro de QA para task_${taskNumber}. Execute runrunit_qa_record_step primeiro.`,
    );
  }

  const pendingItems = record.checklist.filter(
    (item) => !record.results.some((r) => r.item_id === item.id),
  );
  if (pendingItems.length > 0) {
    return rejected(
      SKILL,
      `Ainda há ${pendingItems.length} item(ns) pendente(s): ${pendingItems.map((i) => i.id).join(', ')}.`,
    );
  }

  const report = renderQaReport(record);
  const reportFile = reportPath(root, taskNumber);
  fs.writeFileSync(reportFile, report, 'utf8');

  const failures = record.results.filter((r) => r.status === 'falha' || r.status === 'bloqueado');
  const hasFailures = failures.length > 0;

  if (!input.approved) {
    return {
      status: 'awaiting_approval',
      skill: SKILL,
      summary: `Relatório de QA montado para task_${taskNumber}. ${record.results.length} validação(ões), ${failures.length} falha(s). Aprove com approved: true para publicar no GitHub.`,
      actions: [
        { description: `Relatório local: ${reportFile}` },
        { description: `Preview: ${record.preview_url}` },
        { description: `PR: ${record.pull_request_url}` },
        ...failures.map((f) => ({
          description: `${f.status}: ${f.resumo}`,
        })),
      ],
      warnings: hasFailures ? ['Há falhas. Depois da correção, refaça o code review e o QA.'] : [],
      next_tool: hasFailures ? 'runrunit_prepare_code_review' : null,
    };
  }

  let octokit: Octokit;
  let config: ReturnType<typeof readGithubShareConfig>;
  try {
    config = readGithubShareConfig({ projectRoot: root });
    octokit = createOctokit(config.token);
  } catch (err) {
    return rejected(
      SKILL,
      `Configuração GitHub ausente: ${errorMessage(err)}. Configure GITHUB_TOKEN no host do MCP.`,
    );
  }

  const detected = detectGitRepoFromProjectRoot(root);
  const baseBranch = config.baseBranch || detected.github?.defaultBranch || 'main';
  const qaBranch = `${QA_BRANCH_PREFIX}${branch}`;

  const printFiles: ShareFileEntry[] = [];
  for (const result of record.results) {
    for (const printName of result.prints) {
      const absolute = path.isAbsolute(printName)
        ? printName
        : resolvePrintPath(root, taskNumber, printName);
      if (fs.existsSync(absolute)) {
        const relativePath = `qa/task_${taskNumber}/${path.basename(absolute)}`;
        printFiles.push({
          path: relativePath,
          content: fs.readFileSync(absolute),
        });
      }
    }
  }

  const reportRelativePath = `qa/task_${taskNumber}/relatorio.md`;
  const files: ShareFileEntry[] = [
    ...printFiles,
    { path: reportRelativePath, content: Buffer.from(report, 'utf8') },
  ];

  let commitResult: { commitSha: string };
  try {
    commitResult = await commitFilesToBranch(octokit, {
      owner: config.owner,
      repo: config.repo,
      baseBranch,
      branch: qaBranch,
      files,
      commitMessage: `chore: relatorio de QA para task_${taskNumber}`,
    });
  } catch (err) {
    return rejected(SKILL, `Falha ao publicar arquivos no GitHub: ${errorMessage(err)}`);
  }

  const pullNumber = prNumberFromUrl(record.pull_request_url);
  if (!pullNumber) {
    return rejected(SKILL, 'Não foi possível extrair o número da PR a partir da URL.');
  }

  const imageUrls = printFiles.map((file) =>
    prCommentImageUrl(config.owner, config.repo, branch, qaBranch, file.path),
  );
  const commentBody = buildQaComment(record, commitResult.commitSha, imageUrls, config);

  try {
    await createPullRequestComment(octokit, {
      owner: config.owner,
      repo: config.repo,
      pullNumber,
      body: commentBody,
    });
  } catch (err) {
    return rejected(
      SKILL,
      `Arquivos publicados, mas o comentário na PR falhou: ${errorMessage(err)}`,
    );
  }

  return {
    status: 'executed',
    skill: SKILL,
    summary: hasFailures
      ? `QA publicado com falhas para task_${taskNumber}. Veja o comentário na PR e corrija antes de prosseguir.`
      : `QA aprovado e publicado para task_${taskNumber}.`,
    actions: [
      { description: `Comentário na PR: ${record.pull_request_url}` },
      {
        description: `Relatório: https://github.com/${config.owner}/${config.repo}/blob/${commitResult.commitSha}/${reportRelativePath}`,
      },
      ...imageUrls.map((url) => ({ description: `Print: ${url}` })),
    ],
    warnings: hasFailures
      ? ['Há falhas. Depois da correção, volte ao code review e refaça o QA.']
      : [],
    next_tool: hasFailures ? 'runrunit_prepare_code_review' : null,
  };
}

function buildQaComment(
  record: ReturnType<typeof readSteps> & NonNullable<ReturnType<typeof readSteps>>,
  commitSha: string,
  imageUrls: string[],
  config: { owner: string; repo: string },
): string {
  const ok = record.results.filter((r) => r.status === 'ok').length;
  const failures = record.results.filter((r) => r.status === 'falha' || r.status === 'bloqueado');
  const reportUrl = `https://github.com/${config.owner}/${config.repo}/blob/${commitSha}/qa/task_${record.task_number}/relatorio.md`;

  const lines: string[] = [
    '## QA Automatizado',
    '',
    `- **Status:** ${failures.length === 0 ? 'Aprovado' : 'Ajustes necessários'}`,
    `- **Validações:** ${record.results.length} total, ${ok} OK, ${failures.length} falha(s)`,
    `- **Relatório completo:** ${reportUrl}`,
    '',
  ];

  if (failures.length > 0) {
    lines.push('### Ajustes necessários', '');
    for (const result of failures) {
      const item = record.checklist.find((i) => i.id === result.item_id)!;
      lines.push(`- **${item.criterio}**`);
      if (result.categoria) lines.push(`  - Categoria: ${result.categoria}`);
      if (result.severidade) lines.push(`  - Severidade: ${result.severidade}`);
      if (result.esperado) lines.push(`  - Esperado: ${result.esperado}`);
      if (result.encontrado) lines.push(`  - Encontrado: ${result.encontrado}`);
      lines.push(`  - Resumo: ${result.resumo}`);
      lines.push('');
    }
  }

  if (imageUrls.length > 0) {
    lines.push('### Evidências', '');
    for (const url of imageUrls) {
      lines.push(`![Evidência](${url})`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

function resolveTaskNumber(
  taskId: string | undefined,
  git: GitWorkspacePort,
  root: string,
): string | null {
  const fromInput = parseTaskNumber(taskId);
  if (fromInput) return fromInput;
  return parseTaskNumber(git.currentBranch(root));
}
