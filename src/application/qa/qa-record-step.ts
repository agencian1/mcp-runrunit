import fs from 'node:fs';
import path from 'node:path';
import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';
import {
  errorMessage,
  parseStepResult,
  readPlan,
  readSteps,
  rejected,
  requireProjectRoot,
  resolvePrintPath,
  type QaRecord,
  writeSteps,
} from './shared.js';

const SKILL = 'qa-record-step';
const MAX_PRINTS_PER_STEP = 10;

export type QaRecordStepInput = {
  projectRoot?: string;
  taskId?: string;
  result?: unknown;
};

export function qaRecordStep(input: QaRecordStepInput, git: GitWorkspacePort): WorkflowPlan {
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

  const plan = readPlan(root, taskNumber);
  if (!plan) {
    return rejected(
      SKILL,
      `Nenhum plano de QA para task_${taskNumber}. Execute runrunit_qa_plan primeiro.`,
    );
  }

  const itemIds = new Set(plan.checklist.map((item) => item.id));
  const parsed = parseStepResult(input.result, itemIds);
  if (parsed.error) {
    return rejected(SKILL, parsed.error);
  }
  const result = parsed.result;

  if (result.prints.length > MAX_PRINTS_PER_STEP) {
    return rejected(SKILL, `Limite de ${MAX_PRINTS_PER_STEP} prints por passo.`);
  }

  for (const printPath of result.prints) {
    const absolute = path.isAbsolute(printPath)
      ? printPath
      : resolvePrintPath(root, taskNumber, printPath);
    if (!fs.existsSync(absolute)) {
      return rejected(SKILL, `Print não encontrado: ${absolute}`);
    }
  }

  const previous = readSteps(root, taskNumber);
  const round = (previous?.round ?? 0) + 1;
  const record: QaRecord = {
    task_number: taskNumber,
    preview_url: plan.preview_url,
    pull_request_url: plan.pull_request_url,
    round,
    checklist: plan.checklist,
    roteiro: plan.roteiro,
    results: previous ? [...previous.results, result] : [result],
    timestamp: new Date().toISOString(),
  };

  try {
    writeSteps(root, record);
  } catch (err) {
    return rejected(SKILL, `Falha ao gravar resultado: ${errorMessage(err)}`);
  }

  const pendingItems = plan.checklist.filter(
    (item) => !record.results.some((r) => r.item_id === item.id),
  );

  return {
    status: 'executed',
    skill: SKILL,
    summary: `Resultado gravado para item ${result.item_id}. ${pendingItems.length} item(ns) pendente(s).`,
    actions: [
      { description: `Item: ${result.item_id}` },
      { description: `Status: ${result.status}` },
      { description: `Resumo: ${result.resumo}` },
      ...result.prints.map((p) => ({ description: `Print: ${p}` })),
    ],
    warnings:
      pendingItems.length === 0
        ? []
        : [`Ainda faltam: ${pendingItems.map((i) => i.id).join(', ')}`],
    next_tool: pendingItems.length === 0 ? 'runrunit_qa_publish' : null,
    pending_items: pendingItems.map((i) => i.id),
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
