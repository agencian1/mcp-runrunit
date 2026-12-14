import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';
import { errorMessage, parseQaPlan, rejected, requireProjectRoot, writePlan } from './shared.js';

const SKILL = 'qa-plan';

export type QaPlanInput = {
  projectRoot?: string;
  taskId?: string;
  plan?: unknown;
};

export function qaPlan(input: QaPlanInput, git: GitWorkspacePort): WorkflowPlan {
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

  const parsed = parseQaPlan(input.plan);
  if (parsed.error) {
    return rejected(SKILL, parsed.error);
  }
  const plan = parsed.plan;
  if (plan.task_number !== taskNumber) {
    return rejected(
      SKILL,
      `task_number do plano (${plan.task_number}) não corresponde à task ${taskNumber}.`,
    );
  }

  try {
    writePlan(root, plan);
  } catch (err) {
    return rejected(SKILL, `Falha ao gravar plano: ${errorMessage(err)}`);
  }

  return {
    status: 'awaiting_approval',
    skill: SKILL,
    summary: `Plano de QA para task_${taskNumber} com ${plan.checklist.length} critério(s) e ${plan.roteiro.length} passo(s). Aprove com approved: true para executar as validações.`,
    actions: [
      ...plan.checklist.map((item) => ({
        description: `${item.tipo}: ${item.criterio} (origem: ${item.origem.type} - ${item.origem.value})`,
      })),
      ...plan.roteiro.map((step) => ({
        description: `Passo ${step.passo}: ${step.url_ou_acao} → ${step.item_ids.join(', ')}`,
      })),
    ],
    warnings: [],
    next_tool: 'runrunit_qa_record_step',
    plan,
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
