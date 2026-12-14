import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import { getTask, getTaskDescription } from '../tasks.js';
import { errorMessage, rejected, requireProjectRoot } from './shared.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';

const SKILL = 'prepare-code-review';
const MAX_DIFF_CHARS = 50_000;

export type PrepareCodeReviewInput = {
  projectRoot?: string;
  taskId?: string;
  base?: string;
};

const CHECKLIST = [
  'Aderência ao briefing e ao escopo da task',
  'Lógica e bugs',
  'Segurança e exposição de dados',
  'Performance e chamadas desnecessárias',
  'Acessibilidade',
  'Padrões do projeto e consistência',
  'Testes',
];

export async function prepareCodeReview(
  input: PrepareCodeReviewInput,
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

  let baseRef = input.base?.trim() || 'origin/development';
  if (!git.refExists(root, baseRef)) {
    const fallback = 'origin/homolog';
    if (git.refExists(root, fallback)) {
      baseRef = fallback;
    } else {
      return rejected(SKILL, `A base ${baseRef} não foi encontrada.`);
    }
  }

  const unstaged = git.listChanges(root);
  if (unstaged.length > 0) {
    const files = unstaged.map((c) => c.path).join(', ');
    return rejected(
      SKILL,
      `Há alterações não commitadas (${files}). Commite ou descarte antes de revisar.`,
    );
  }

  const headSha = git.headSha(root);
  if (!headSha) {
    return rejected(SKILL, 'Não foi possível ler o HEAD do repositório.');
  }

  let changedFiles: string[];
  try {
    changedFiles = git.changedFilesAgainst(root, baseRef);
  } catch (err) {
    return rejected(SKILL, `Falha ao listar arquivos alterados: ${errorMessage(err)}`);
  }

  let diff: string;
  let truncated = false;
  try {
    diff = git.diffAgainst(root, baseRef);
    if (diff.length > MAX_DIFF_CHARS) {
      diff = diff.slice(0, MAX_DIFF_CHARS);
      truncated = true;
    }
  } catch (err) {
    return rejected(SKILL, `Falha ao gerar diff: ${errorMessage(err)}`);
  }

  let taskTitle: string;
  let taskDescription = '';
  try {
    const task = await getTask(Number(taskNumber));
    const record = task as Record<string, unknown>;
    taskTitle = typeof record.title === 'string' ? record.title : '';
    if (typeof record.description === 'string') {
      taskDescription = record.description;
    }
  } catch (err) {
    return rejected(SKILL, `Falha ao buscar task ${taskNumber}: ${errorMessage(err)}`);
  }
  try {
    const rich = await getTaskDescription(Number(taskNumber));
    if (rich.description) {
      taskDescription = rich.description;
    }
  } catch {
    /* descrição rica é opcional */
  }

  return {
    status: 'executed',
    skill: SKILL,
    summary: `Code review preparado para task_${taskNumber} (${changedFiles.length} arquivos alterados).`,
    actions: [
      { description: `HEAD: ${headSha}` },
      { description: `Base: ${baseRef}` },
      { description: `Arquivos alterados: ${changedFiles.join(', ') || '(nenhum)'}` },
      { description: `Diff${truncated ? ' (truncado)' : ''}:\n${diff}` },
      ...CHECKLIST.map((item) => ({ description: `[ ] ${item}` })),
    ],
    warnings: truncated
      ? [
          'Diff truncado para 50.000 caracteres. Para arquivos grandes, peça resumo seletivo por arquivo.',
        ]
      : [],
    next_tool: 'runrunit_record_code_review',
    task_number: taskNumber,
    head_sha: headSha,
    base: baseRef,
    changed_files: changedFiles,
    task_title: taskTitle,
    task_description: taskDescription,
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
