import { prepareCodeReview } from '../../application/code-review/prepare-code-review.js';
import { recordCodeReview } from '../../application/code-review/record-code-review.js';
import { qaPlan } from '../../application/qa/qa-plan.js';
import { qaPrepare } from '../../application/qa/qa-prepare.js';
import { qaPublish } from '../../application/qa/qa-publish.js';
import { qaRecordStep } from '../../application/qa/qa-record-step.js';
import { GitCliWorkspace } from '../driven/git-workspace.js';

const git = new GitCliWorkspace();

const projectRootProp = {
  type: 'string',
  description:
    'Absolute path of the git repository. Required for tools that read or write that repo.',
};

export const REVIEW_QA_TOOLS = [
  /**
   * @namedTools runrunit_prepare_code_review
   */
  {
    name: 'runrunit_prepare_code_review',
    description:
      'Prepares the context for code review on the current task branch. Reads task title, description, changed files and full diff against origin/development. Returns a checklist of review categories and points to runrunit_record_code_review. Rejects if there are uncommitted changes.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        base: {
          type: 'string',
          description: 'Base ref for diff. Default origin/development, fallback origin/homolog.',
        },
      },
      required: ['project_root'],
    },
  },
  /**
   * @namedTools runrunit_record_code_review
   */
  {
    name: 'runrunit_record_code_review',
    description:
      'Records one round of code review findings. findings is an array of objects with file, line, category, severity (bloqueante, importante or sugestao), problema and ajuste. Veredict is approved when no blocking or important findings exist, otherwise changes_requested. The tool stores the review under .runrunit/reviews/task_<n>/ and points to commit-per-file for fixes or create-pr-github when approved.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        base: {
          type: 'string',
          description: 'Base ref used during prepare_code_review.',
        },
        findings: {
          type: 'array',
          description: 'Review findings from the agent.',
          items: {
            type: 'object',
            properties: {
              file: { type: 'string', description: 'File path present in the diff.' },
              line: { type: 'number', description: 'Optional line number.' },
              category: {
                type: 'string',
                description: 'Review category, e.g. logica, seguranca, performance.',
              },
              severity: {
                type: 'string',
                enum: ['bloqueante', 'importante', 'sugestao'],
                description: 'bloqueante/importante blocks the PR; sugestao does not.',
              },
              problema: { type: 'string', description: 'What is wrong.' },
              ajuste: { type: 'string', description: 'How to fix it.' },
            },
            required: ['category', 'severity', 'problema', 'ajuste'],
          },
        },
      },
      required: ['project_root'],
    },
  },
  /**
   * @namedTools runrunit_qa_prepare
   */
  {
    name: 'runrunit_qa_prepare',
    description:
      'Prepares visual QA after the PR is open. Downloads images attached to the task, returns the task description and points to runrunit_qa_plan. Requires preview_url and pull_request_url.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        preview_url: { type: 'string', description: 'Preview or deploy URL to validate.' },
        pull_request_url: { type: 'string', description: 'URL of the GitHub pull request.' },
      },
      required: ['project_root', 'preview_url', 'pull_request_url'],
    },
  },
  /**
   * @namedTools runrunit_qa_plan
   */
  {
    name: 'runrunit_qa_plan',
    description:
      'Stores the QA checklist and execution roadmap. plan is an object with task_number, preview_url, pull_request_url, checklist (id, criterio, origem {type, value}, tipo, viewports) and roteiro (passo, url_ou_acao, item_ids). Every checklist item must cite a briefing or image origin. Returns awaiting_approval so the user can confirm before running the checks.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        plan: {
          type: 'object',
          description: 'QA plan with checklist and execution roadmap.',
          properties: {
            task_number: { type: 'string' },
            preview_url: { type: 'string' },
            pull_request_url: { type: 'string' },
            checklist: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string' },
                  criterio: { type: 'string' },
                  origem: {
                    type: 'object',
                    properties: {
                      type: { type: 'string', enum: ['briefing', 'imagem'] },
                      value: { type: 'string' },
                    },
                  },
                  tipo: { type: 'string', enum: ['visual', 'conteudo', 'funcional'] },
                  viewports: { type: 'array', items: { type: 'string' } },
                },
              },
            },
            roteiro: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  passo: { type: 'number' },
                  url_ou_acao: { type: 'string' },
                  item_ids: { type: 'array', items: { type: 'string' } },
                },
              },
            },
          },
        },
      },
      required: ['project_root', 'plan'],
    },
  },
  /**
   * @namedTools runrunit_qa_record_step
   */
  {
    name: 'runrunit_qa_record_step',
    description:
      'Records the result of one QA validation step. result must include item_id, status (ok, falha, bloqueado), resumo, optional esperado, encontrado, categoria, severidade and prints (local paths inside .runrunit/qa/task_<n>/prints/). Visual failures require at least one print. When all checklist items are recorded, next_tool points to runrunit_qa_publish.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        result: {
          type: 'object',
          properties: {
            item_id: { type: 'string' },
            status: { type: 'string', enum: ['ok', 'falha', 'bloqueado'] },
            resumo: { type: 'string' },
            esperado: { type: 'string' },
            encontrado: { type: 'string' },
            categoria: {
              type: 'string',
              enum: [
                'elemento_ausente',
                'cor',
                'espacamento',
                'posicionamento',
                'tipografia',
                'conteudo',
                'funcional',
              ],
            },
            severidade: { type: 'string', enum: ['baixa', 'media', 'alta'] },
            prints: { type: 'array', items: { type: 'string' } },
          },
          required: ['item_id', 'status', 'resumo'],
        },
      },
      required: ['project_root', 'result'],
    },
  },
  /**
   * @namedTools runrunit_qa_publish
   */
  {
    name: 'runrunit_qa_publish',
    description:
      'Publishes the QA report. With approved: true, uploads the report and prints to a qa/task_<n> branch on GitHub and posts a summary comment on the pull request. If there are failures, next_tool points back to runrunit_prepare_code_review so the agent can fix and restart the review/QA loop.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: projectRootProp,
        task_id: { type: 'string', description: 'Task number or task_[número].' },
        approved: {
          type: 'boolean',
          description:
            'Default false. When false returns the report plan. Set true only after reviewing it.',
        },
      },
      required: ['project_root'],
    },
  },
];

export async function runReviewQaTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ handled: true; result: unknown } | { handled: false }> {
  switch (name) {
    case 'runrunit_prepare_code_review':
      return {
        handled: true,
        result: await prepareCodeReview(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            base: optionalString(args.base),
          },
          git,
        ),
      };
    case 'runrunit_record_code_review':
      return {
        handled: true,
        result: recordCodeReview(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            base: optionalString(args.base),
            findings: Array.isArray(args.findings) ? args.findings : undefined,
          },
          git,
        ),
      };
    case 'runrunit_qa_prepare':
      return {
        handled: true,
        result: await qaPrepare(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            previewUrl: optionalString(args.preview_url),
            pullRequestUrl: optionalString(args.pull_request_url),
          },
          git,
        ),
      };
    case 'runrunit_qa_plan':
      return {
        handled: true,
        result: qaPlan(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            plan: args.plan,
          },
          git,
        ),
      };
    case 'runrunit_qa_record_step':
      return {
        handled: true,
        result: qaRecordStep(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            result: args.result,
          },
          git,
        ),
      };
    case 'runrunit_qa_publish':
      return {
        handled: true,
        result: await qaPublish(
          {
            projectRoot: optionalString(args.project_root),
            taskId: optionalString(args.task_id),
            approved: args.approved === true,
          },
          git,
        ),
      };
    default:
      return { handled: false };
  }
}

function optionalString(value: unknown): string | undefined {
  if (value == null) return undefined;
  const text = String(value).trim();
  return text || undefined;
}
