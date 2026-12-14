import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';
import {
  computeVeredict,
  errorMessage,
  latestReviewPath,
  readLatestReview,
  rejected,
  requireProjectRoot,
  type ReviewFinding,
  type ReviewRecord,
  validateFindings,
  writeReviewRecord,
} from './shared.js';

const SKILL = 'record-code-review';
const MAX_ROUNDS = 5;

export type RecordCodeReviewInput = {
  projectRoot?: string;
  taskId?: string;
  base?: string;
  findings?: unknown[];
};

export function recordCodeReview(
  input: RecordCodeReviewInput,
  git: GitWorkspacePort,
): WorkflowPlan {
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

  const base = input.base?.trim() || 'origin/development';
  const headSha = git.headSha(root);
  if (!headSha) {
    return rejected(SKILL, 'Não foi possível ler o HEAD do repositório.');
  }

  let changedFiles: string[];
  try {
    changedFiles = git.changedFilesAgainst(root, base);
  } catch (err) {
    return rejected(SKILL, `Falha ao listar arquivos alterados: ${errorMessage(err)}`);
  }

  const validation = validateFindings(input.findings ?? [], changedFiles);
  if (validation.error) {
    return rejected(SKILL, validation.error);
  }
  const findings: ReviewFinding[] = validation.findings;

  const previous = readLatestReview(root, taskNumber);
  const round = (previous?.round ?? 0) + 1;
  if (round > MAX_ROUNDS) {
    return rejected(
      SKILL,
      `Limite de ${MAX_ROUNDS} rodadas atingido. Escalone os achados restantes para o usuário.`,
    );
  }

  const veredict = computeVeredict(findings);
  const record: ReviewRecord = {
    task_number: taskNumber,
    head_sha: headSha,
    round,
    veredict,
    findings,
    timestamp: new Date().toISOString(),
  };

  try {
    writeReviewRecord(root, taskNumber, record);
  } catch (err) {
    return rejected(SKILL, `Falha ao gravar revisão: ${errorMessage(err)}`);
  }

  const pendingFindings = findings.filter(
    (f) => f.severity === 'bloqueante' || f.severity === 'importante',
  );
  const suggestions = findings.filter((f) => f.severity === 'sugestao');

  return {
    status: 'executed',
    skill: SKILL,
    summary:
      veredict === 'approved'
        ? `Code review aprovado na rodada ${round}. ${suggestions.length} sugestão(ões) não aplicada(s).`
        : `Code review reprovado na rodada ${round}. ${pendingFindings.length} achado(s) precisa(m) de ajuste.`,
    actions: [
      { description: `Veredito: ${veredict}` },
      { description: `Rodada: ${round}/${MAX_ROUNDS}` },
      { description: `Arquivo de revisão: ${latestReviewPath(root, taskNumber)}` },
      ...findings.map((f) => ({
        description: `${f.severity.toUpperCase()} ${f.category}${f.file ? ` - ${f.file}${f.line ? `:${f.line}` : ''}` : ''}: ${f.problema}`,
      })),
    ],
    warnings:
      veredict === 'approved' && suggestions.length > 0
        ? [`${suggestions.length} sugestão(ões) registrada(s) e não aplicada(s).`]
        : [],
    next_tool: veredict === 'approved' ? 'runrunit_create_pr_github' : 'runrunit_commit_per_file',
    veredict,
    round,
    head_sha: headSha,
    findings,
  };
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
