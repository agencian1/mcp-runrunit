import fs from 'node:fs';
import type { GitWorkspacePort, WorkflowPlan } from '../../domain/github-workflow.js';
import { downloadDocument, listTaskDocuments } from '../documents.js';
import { getTask, getTaskDescription } from '../tasks.js';
import {
  errorMessage,
  ensureQaDirs,
  rejected,
  requireProjectRoot,
  resolveReferencePath,
} from './shared.js';
import { parseTaskNumber, taskBranchName } from '../../domain/github-workflow.js';

const SKILL = 'qa-prepare';
const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const IMAGE_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.webp'];

export type QaPrepareInput = {
  projectRoot?: string;
  taskId?: string;
  previewUrl?: string;
  pullRequestUrl?: string;
};

export async function qaPrepare(
  input: QaPrepareInput,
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

  const previewUrl = input.previewUrl?.trim();
  const pullRequestUrl = input.pullRequestUrl?.trim();
  if (!previewUrl) {
    return rejected(SKILL, 'preview_url é obrigatório.');
  }
  if (!pullRequestUrl) {
    return rejected(SKILL, 'pull_request_url é obrigatório.');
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

  const downloaded: string[] = [];
  try {
    const documents = await listTaskDocuments(Number(taskNumber));
    const images = documents.filter(
      (doc) =>
        IMAGE_MIME_TYPES.includes(doc.data_content_type.toLowerCase()) ||
        IMAGE_EXTENSIONS.some((ext) => doc.file_name.toLowerCase().endsWith(ext)),
    );

    ensureQaDirs(root, taskNumber);
    for (const doc of images) {
      const { buffer, filename } = await downloadDocument(doc.id);
      const dest = resolveReferencePath(root, taskNumber, filename);
      fs.writeFileSync(dest, buffer);
      downloaded.push(dest);
    }
  } catch (err) {
    return rejected(SKILL, `Falha ao baixar anexos da task: ${errorMessage(err)}`);
  }

  const gitignorePath = `${root}/.gitignore`;
  let gitignoreWarning: string | undefined;
  try {
    const content = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
    if (!content.includes('.runrunit/')) {
      gitignoreWarning =
        'A pasta .runrunit/ ainda não está no .gitignore. Adicione-a para evitar commit acidental de relatórios e prints.';
    }
  } catch {
    /* ignore */
  }

  return {
    status: 'executed',
    skill: SKILL,
    summary: `QA preparado para task_${taskNumber}. ${downloaded.length} imagem(ns) de referência baixada(s).`,
    actions: [
      { description: `Task: ${taskTitle || taskNumber}` },
      { description: `Preview: ${previewUrl}` },
      { description: `PR: ${pullRequestUrl}` },
      { description: `Briefing:\n${taskDescription || '(sem descrição)'}` },
      ...downloaded.map((path) => ({ description: `Referência: ${path}` })),
      {
        description:
          'Monte o checklist a partir do briefing e das imagens. Cada item deve ter origem.',
      },
      { description: 'Use viewports 425, 768 e 1440 para validações de UI.' },
    ],
    warnings: gitignoreWarning ? [gitignoreWarning] : [],
    next_tool: 'runrunit_qa_plan',
    task_number: taskNumber,
    preview_url: previewUrl,
    pull_request_url: pullRequestUrl,
    references: downloaded,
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
