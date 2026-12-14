import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import * as comments from '../../application/comments.js';
import * as discord from '../../application/discord.js';
import { detectPlatformFromTask } from '../../application/detect_platform.js';
import * as devSuggestions from '../../application/dev_suggestions.js';
import * as projects from '../../application/projects.js';
import * as tasks from '../../application/tasks.js';
import { taskUpdateToApiPayload } from '../../infrastructure/mappers/custom_fields_mapper.js';
import type { CategoryFilter } from '../../application/cursor-catalog.js';
import { installCursorSkills } from '../../application/install-cursor-skills.js';
import { installCursorAgents } from '../../application/install-cursor-agents.js';
import { listCursorCatalog } from '../../application/list-cursor-catalog.js';
import { getPrTemplate } from '../../application/pr-template.js';
import { GITHUB_WORKFLOW_TOOLS, runGithubWorkflowTool } from './github-workflow-tools.js';
import { REVIEW_QA_TOOLS, runReviewQaTool } from './review-qa-tools.js';
import { shareCursorAgent, shareCursorSkill } from '../../application/share-cursor-github.js';
import {
  shareCursorAgentBitbucket,
  shareCursorSkillBitbucket,
} from '../../application/share-cursor-bitbucket.js';
import { RunrunitAPIError } from '../driven/api.js';
import { ShareBitbucketConfigError } from '../driven/bitbucket.js';
import { ShareGithubConfigError } from '../driven/github.js';
import { captureExceptionWithContext } from '../../observability/sentry.js';

const taskCommentSectionProperties = {
  escopo: {
    type: 'string' as const,
    description:
      'Context of the implementation or fix. Example: correção no checkout. Plain text only.',
  },
  como_foi_feito: {
    type: 'string' as const,
    description:
      'Whether the change was code or panel configuration, and what changed. Example: Atualizei o código X do arquivo xyz.ts. Plain text only.',
  },
  arquivos_configuracoes: {
    type: 'string' as const,
    description:
      'Paths or links of the affected files or settings. Example: src/checkout/xyz.ts. Plain text and raw URLs only.',
  },
  como_validar: {
    type: 'string' as const,
    description:
      'Step-by-step test instructions, at least two non-empty lines. Example: "1. Acesse o link de preview:\\n2. Navegue até a sessão Y". Plain text only.',
  },
  links: {
    type: 'string' as const,
    description:
      'Reference links for validation, including preview and PR/MR URLs. Raw URLs only, no Markdown.',
  },
  url_antes: {
    type: 'string' as const,
    description:
      "Optional. URL of the before state or evidence image. When set, the server appends 'Antes: <url>' at the end of Links. Capture evidence with the registrar-evidencias skill first.",
  },
  url_depois: {
    type: 'string' as const,
    description:
      "Optional. URL of the after state or evidence image. When set, the server appends 'Depois: <url>' at the end of Links.",
  },
};

const taskCommentRequiredSections = [
  'escopo',
  'como_foi_feito',
  'arquivos_configuracoes',
  'como_validar',
  'links',
] as const;

function taskCommentTextFromArgs(a: Record<string, unknown>): string {
  return comments.buildTaskComment(
    {
      escopo: a.escopo != null ? String(a.escopo) : '',
      como_foi_feito: a.como_foi_feito != null ? String(a.como_foi_feito) : '',
      arquivos_configuracoes:
        a.arquivos_configuracoes != null ? String(a.arquivos_configuracoes) : '',
      como_validar: a.como_validar != null ? String(a.como_validar) : '',
      links: a.links != null ? String(a.links) : '',
    },
    {
      url_antes: a.url_antes != null ? String(a.url_antes) : undefined,
      url_depois: a.url_depois != null ? String(a.url_depois) : undefined,
    },
  );
}

export const TOOLS = [
  /**
   * @namedTools runrunit_list_projects
   */
  {
    name: 'runrunit_list_projects',
    description:
      'List all projects from Runrun.it. Optional filters: client_id, project_group_id, is_closed, is_active, page, limit.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        client_id: { type: 'number', description: 'Filter by client ID' },
        project_group_id: { type: 'number', description: 'Filter by project group ID' },
        is_closed: { type: 'boolean', description: 'Filter by closed state' },
        is_active: { type: 'boolean', description: 'Filter by active state' },
        page: { type: 'number', description: 'Page number (default 1)' },
        limit: { type: 'number', description: 'Items per page (1-100)' },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_list_tasks
   */
  {
    name: 'runrunit_list_tasks',
    description:
      'List tasks from Runrun.it. Optional filters: ids, user_id, follower_id, responsible_id, assignee_id, filter_id, board_stage_id, project_id, is_closed, is_working_on, sort, sort_dir, page, limit.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        ids: { type: 'string', description: 'Comma-separated task IDs' },
        user_id: { type: 'string', description: 'Creator user ID' },
        follower_id: { type: 'string', description: 'Follower user ID' },
        responsible_id: {
          type: 'string',
          description: "Responsible/assignee user ID (e.g. for 'Minhas partes abertas')",
        },
        assignee_id: { type: 'string', description: 'Assignee/executor principal user ID' },
        filter_id: {
          type: 'number',
          description: "ID of a task filter (e.g. 'Minhas partes abertas')",
        },
        board_stage_id: { type: 'number', description: 'Filter by board stage (e.g. Ongoing)' },
        project_id: { type: 'number', description: 'Project ID' },
        is_closed: { type: 'boolean', description: 'Filter by delivered tasks' },
        is_working_on: { type: 'boolean', description: 'Filter by in progress' },
        sort: { type: 'string', description: 'Sort field (e.g. close_date, queue_position)' },
        sort_dir: { type: 'string', enum: ['asc', 'desc'], description: 'Sort direction' },
        page: { type: 'number', description: 'Page number (default 1)' },
        limit: { type: 'number', description: 'Items per page (1-100)' },
      },
      required: [],
    },
  },
  {
    name: 'runrunit_list_task_filters',
    description:
      "List all task filters available to the current user. Use to find filter_id for 'Minhas partes abertas' or other filters.",
    inputSchema: {
      type: 'object' as const,
      properties: {},
      required: [],
    },
  },
  {
    name: 'runrunit_list_board_stages',
    description:
      'List board stages (Task, Ongoing, Manager Validation, etc.). Use board_id from a task. Returns stages with id and name — use with runrunit_move_task_stage when moving tasks by stage name.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        board_id: { type: 'number', description: 'Board ID (from task.board_id)' },
      },
      required: ['board_id'],
    },
  },
  /**
   * @namedTools runrunit_move_task_stage
   */
  {
    name: 'runrunit_move_task_stage',
    description:
      "Moves a task to a board stage (column). Tasks must only advance; backward move is allowed only to 'Task' or 'Blocked Task' (e.g. impediment or not finished). Use board_stage_name or board_stage_id. For stages that require 'Link da branch', fill it first with runrunit_update_task.",
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'number', description: 'Task ID to move' },
        board_stage_name: {
          type: 'string',
          description:
            "Stage name (e.g. 'Task', 'Ongoing', 'Manager Validation', 'Ready for production'). Partial match, case-insensitive.",
        },
        board_stage_id: {
          type: 'number',
          description: 'Stage ID (from runrunit_list_board_stages)',
        },
      },
      required: ['task_id'],
    },
  },
  {
    name: 'runrunit_get_task',
    description:
      'Get a single task by ID from Runrun.it. Note: the rich description is on a separate endpoint — use runrunit_get_task_description to fetch it.',
    inputSchema: {
      type: 'object' as const,
      properties: { id: { type: 'number', description: 'Task ID' } },
      required: ['id'],
    },
  },
  {
    name: 'runrunit_get_task_description',
    description:
      'Get the rich-text description of a task. Use this after runrunit_get_task to load the full task context (requirements, acceptance criteria, links, etc.) before starting work.',
    inputSchema: {
      type: 'object' as const,
      properties: { task_id: { type: 'number', description: 'Task ID' } },
      required: ['task_id'],
    },
  },
  /**
   * @namedTools runrunit_list_subtasks
   */
  {
    name: 'runrunit_list_subtasks',
    description: 'Use for listing subtasks of a task from Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: { task_id: { type: 'number', description: 'Parent task ID' } },
      required: ['task_id'],
    },
  },
  /**
   * @namedTools runrunit_create_task
   */
  {
    name: 'runrunit_create_task',
    description:
      'Create a task on Runrun.it in board Ongoing (ID: 96356) in column Task by default and assignee from who is call the tool. Requires title (eg.: [project_name] - task_name) and type_id. Optional: description (rich description via Task Description API, appended to any existing text), project_id, assignments, desired_date, etc.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        title: { type: 'string', description: 'Task title' },
        type_id: { type: 'number', description: 'Task type ID' },
        description: {
          type: 'string',
          description:
            'Task description body (optional). Stored via PUT /tasks/:id/description after create; new text is appended after any content already on the task, never replacing it outright.',
        },
        project_id: { type: 'number', description: 'Project ID' },
        project_name: { type: 'string', description: 'Project name' },
        board_name: { type: 'string', description: 'Board name' },
        board_stage_name: { type: 'string', description: 'Board stage name' },
        on_going: { type: 'boolean', description: 'Ongoing task' },
        desired_date: { type: 'string', description: 'Desired delivery date (ISO)' },
        desired_start_date: { type: 'string', description: 'Desired start date (ISO)' },
        tag_list: { type: 'string', description: 'Comma-separated tags' },
        assignments: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              assignee_id: { type: 'string' },
              team_id: { type: 'number' },
            },
            required: ['assignee_id'],
          },
          description: 'Assignments',
        },
      },
      required: ['title', 'type_id'],
    },
  },
  /**
   * @namedTools runrunit_update_task
   */
  {
    name: 'runrunit_update_task',
    description:
      "Update a task on Runrun.it. Pass task ID and an object with fields to update (e.g. title, desired_date). For the PR/branch link use link_da_branch (URL); it is stored in the custom field 'Link da branch' (custom_32). When posting a task report, use link_da_branch_relatorio (URL) to store the branch link in custom_12. To move a task between columns (Task, Ongoing, Manager Validation), use runrunit_move_task_stage.",
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: { type: 'number', description: 'Task ID' },
        task: {
          type: 'object',
          description:
            "Fields to update (e.g. { title: 'New title' }, { link_da_branch: 'https://github.com/.../pull/21' }, { link_da_branch_relatorio: 'https://github.com/.../tree/feature-branch' }). link_da_branch maps to custom_32; link_da_branch_relatorio maps to custom_12 for task reports.",
          properties: {
            title: { type: 'string', description: 'Task title' },
            desired_date: { type: 'string', description: 'Desired date (ISO)' },
            link_da_branch: {
              type: 'string',
              description:
                "URL of the PR or branch (stored in custom field 'Link da branch', custom_32, e.g. https://github.com/org/repo/pull/21)",
            },
            link_da_branch_relatorio: {
              type: 'string',
              description:
                'Branch link for task reports (stored in custom_12; use when posting a report about what was done on the task)',
            },
          },
          additionalProperties: true,
        },
      },
      required: ['id', 'task'],
    },
  },
  /**
   * @namedTools runrunit_delete_task
   */
  {
    name: 'runrunit_delete_task',
    description: 'Delete a task on Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: { id: { type: 'number', description: 'Task ID' } },
      required: ['id'],
    },
  },
  /**
   * @namedTools runrunit_create_workflow
   */
  {
    name: 'runrunit_create_workflow',
    description:
      'Create a workflow for a task (starts tracking eligibility). Task must not be closed, ongoing, or already have a workflow.',
    inputSchema: {
      type: 'object' as const,
      properties: { task_id: { type: 'number', description: 'Task ID' } },
      required: ['task_id'],
    },
  },
  /**
   * @namedTools runrunit_assignment_play
   */
  {
    name: 'runrunit_assignment_play',
    description:
      'Start tracking work on a task (play). Pauses current task if assignee is already working on another. Always ensure that the task is in the Ongoing column (board_stage_id: 96356) before calling this tool.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'number', description: 'Task ID' },
        assignment_id: {
          type: 'string',
          description: 'Assignment ID (from task.assignments[].id)',
        },
      },
      required: ['task_id', 'assignment_id'],
    },
  },
  {
    name: 'runrunit_list_task_comments',
    description: 'List all comments on a task in Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: { task_id: { type: 'number', description: 'Task ID' } },
      required: ['task_id'],
    },
  },
  /**
   * @namedTools runrunit_get_comment
   */
  {
    name: 'runrunit_get_comment',
    description: 'Get a single comment by ID from Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: { id: { type: 'number', description: 'Comment ID' } },
      required: ['id'],
    },
  },
  /**
   * @namedTools runrunit_create_comment
   */
  {
    name: 'runrunit_create_comment',
    description:
      'Create a comment on a task in Runrun.it using the standard template. The server assembles plain text (no Markdown) in this order: Escopo, Como foi feito, Quais arquivos/configurações foram afetadas, Como validar, Links. Every section is required. Como validar must have at least two steps, one per line. Optional url_antes and url_depois are appended at the end of Links as "Antes: <url>" and "Depois: <url>" after capturing evidence with the registrar-evidencias skill.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'number', description: 'Task ID' },
        ...taskCommentSectionProperties,
      },
      required: ['task_id', ...taskCommentRequiredSections],
    },
  },
  /**
   * @namedTools runrunit_update_comment
   */
  {
    name: 'runrunit_update_comment',
    description:
      'Update a comment on Runrun.it. Send the same standard template sections as runrunit_create_comment (Escopo, Como foi feito, Quais arquivos/configurações foram afetadas, Como validar, Links). Plain text and raw URLs only. Optional url_antes and url_depois are appended at the end of Links.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        id: { type: 'number', description: 'Comment ID' },
        ...taskCommentSectionProperties,
      },
      required: ['id', ...taskCommentRequiredSections],
    },
  },
  /**
   * @namedTools runrunit_delete_comment
   */
  {
    name: 'runrunit_delete_comment',
    description: 'Delete a comment on Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: { id: { type: 'number', description: 'Comment ID' } },
      required: ['id'],
    },
  },
  /**
   * @namedTools runrunit_comment_reaction
   */
  {
    name: 'runrunit_comment_reaction',
    description: 'Add a reaction (emoji) to a comment on Runrun.it.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        comment_id: { type: 'number', description: 'Comment ID' },
        emoji: { type: 'string', description: 'Emoji character (e.g. 👍)' },
      },
      required: ['comment_id', 'emoji'],
    },
  },
  /**
   * @namedTools runrunit_create_external_comment
   */
  {
    name: 'runrunit_create_external_comment',
    description:
      'For create a comment in the external/guest channel on a task in Runrun.it, use only text simple, without Markdown. Use this for comments shared with external clients (channel_name: guest).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_id: { type: 'number', description: 'Task ID' },
        text: { type: 'string', description: 'Comment text' },
      },
      required: ['task_id', 'text'],
    },
  },
  /**
   * @namedTools runrunit_suggest_devs_with_free_queue
   */
  {
    name: 'runrunit_suggest_devs_with_free_queue',
    description:
      'Sugere desenvolvedores com fila mais livre com base em tarefas na coluna Task, considerando estimativas e filtros opcionais (time, projeto, tags).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        limit: {
          type: 'number',
          description: 'Número máximo de devs sugeridos (1 a 10, padrão 3).',
          minimum: 1,
          maximum: 10,
        },
        team_id: {
          type: 'string',
          description: 'ID de time para filtrar desenvolvedores.',
        },
        tribe_id: {
          type: 'string',
          description: 'ID de tribo para filtrar desenvolvedores.',
        },
        squad_id: {
          type: 'string',
          description: 'ID de squad para filtrar desenvolvedores.',
        },
        project_tag: {
          type: 'string',
          description: 'Tag de projeto para filtrar tarefas.',
        },
        project_id: {
          type: 'number',
          description: 'ID de projeto para filtrar tarefas.',
        },
        developer_ids: {
          type: 'array',
          items: { type: 'string' },
          description: 'Lista explícita de IDs de desenvolvedores candidatos (Runrun.it).',
        },
        only_active_devs: {
          type: 'boolean',
          description:
            'Se verdadeiro, tenta considerar apenas desenvolvedores ativos (por exemplo, não de férias).',
        },
        board_id: {
          type: 'number',
          description:
            'ID do board Kanban onde está a coluna Task. Necessário se task_stage_ids não for informado.',
        },
        task_stage_ids: {
          type: 'array',
          items: { type: 'number' },
          description:
            'IDs de estágios/colunas que representam a coluna Task. Se não informado, tenta identificar por convenção de nome no board informado.',
        },
        load_strategy: {
          type: 'string',
          enum: ['tasks_and_time', 'only_tasks', 'only_time'],
          description:
            'Estratégia de cálculo de carga: tasks_and_time (padrão), only_tasks ou only_time.',
        },
        include_zero_tasks: {
          type: 'boolean',
          description:
            'Se verdadeiro, inclui devs elegíveis sem tarefas na coluna Task (padrão true).',
        },
        only_developers: {
          type: 'boolean',
          description:
            'Se verdadeiro, considera apenas desenvolvedores; exclui Gestor, Social, Inovação, etc. (padrão true).',
        },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_project_detect_platform
   */
  {
    name: 'runrunit_project_detect_platform',
    description:
      'Identifies the project platform based on task tags in Runrun.it (Node, Python, Ruby, Go, Rust, etc.) and suggests the command to upload the development environment. The platform is defined by task tags (tags_data/tag_list), not by repository files.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        task_id: {
          type: 'number',
          description:
            'ID da task no Runrun.it. As tags dessa task definem a plataforma (ex.: node, react, python).',
        },
      },
      required: ['task_id'],
    },
  },
  /**
   * @namedTools runrunit_list_cursor_catalog
   */
  {
    name: 'runrunit_list_cursor_catalog',
    description:
      'List bundled Cursor skills and agents from cursor-catalog.json with optional filters (platform, technology, utility). Use before install to discover ids and descriptions. Does not copy files.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        kind: {
          type: 'string',
          enum: ['skills', 'agents', 'all'],
          description: 'What to list (default all).',
        },
        platform: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Filter by platform tags (e.g. runrunit, github). AND with other category filters.',
        },
        technology: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by technology tags (e.g. react, typescript).',
        },
        utility: {
          type: 'array',
          items: { type: 'string' },
          description: 'Filter by utility tags (e.g. workflow, evidence, quality).',
        },
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to mcp-runrunit package root. If omitted, resolves near the installed package.',
        },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_get_pr_template
   */
  {
    name: 'runrunit_get_pr_template',
    description:
      'Returns the pull request title format and body from .github/PULL_REQUEST_TEMPLATE.md. Use before gh pr create or when opening PRs manually so the description follows the project standard. Optional fields fill the template (change_type, description, task_id, type, title_description, include_visual_evidence, references).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to the repo root containing .github/PULL_REQUEST_TEMPLATE.md. If omitted, resolves from cwd or the mcp-runrunit package.',
        },
        change_type: {
          type: 'string',
          enum: ['bug', 'feature', 'refactor', 'docs', 'layout'],
          description: 'Marks the corresponding checkbox in the template body.',
        },
        description: {
          type: 'string',
          description: 'Fills the Descrição section.',
        },
        task_id: {
          type: 'string',
          description: 'Task id for the PR title (e.g. task0123).',
        },
        type: {
          type: 'string',
          description: 'Conventional type for the PR title (e.g. feat, fix, docs).',
        },
        title_description: {
          type: 'string',
          description: 'Short description for the PR title.',
        },
        include_visual_evidence: {
          type: 'boolean',
          description:
            'When false, omits the Evidências Visuais section. Default true when omitted.',
        },
        references: {
          type: 'object',
          description: 'Optional links for the Referências section.',
          properties: {
            task: { type: 'string' },
            figma: { type: 'string' },
            document: { type: 'string' },
          },
        },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_install_cursor_skills
   */
  {
    name: 'runrunit_install_cursor_skills',
    description:
      'Local install only: copies bundled Cursor skills from mcp-runrunit (cursor-skills/) into ~/.cursor/skills or project .cursor/skills (os.homedir). Use when the user wants to sync skills onto their machine (onboarding, pull package skills locally). Prefer dry_run:true first. NOT for sharing via GitHub or “compartilhar / dividir com o time” in the repo — that is runrunit_share_cursor_skill. Optional skill_names, categories (platform/technology/utility), target global|project, project_root, source_dir. Use runrunit_list_cursor_catalog to discover ids.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        dry_run: {
          type: 'boolean',
          description:
            'If true, only lists what would be copied (no writes). Recommended before first sync.',
        },
        skill_names: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional skill ids to copy (e.g. registrar-evidencias). Intersects with categories when both are set. If omitted, copies all matching categories or everything.',
        },
        categories: {
          type: 'object',
          description:
            'Optional category filters (AND across dimensions). Example: { "platform": ["runrunit"] }.',
          properties: {
            platform: { type: 'array', items: { type: 'string' } },
            technology: { type: 'array', items: { type: 'string' } },
            utility: { type: 'array', items: { type: 'string' } },
          },
        },
        target: {
          type: 'string',
          enum: ['global', 'project'],
          description:
            'global = ~/.cursor/skills (default). project = <project_root>/.cursor/skills — requires project_root when target is project.',
        },
        project_root: {
          type: 'string',
          description:
            'Absolute path to the project root when target is project. Ignored when target is global.',
        },
        source_dir: {
          type: 'string',
          description:
            'Optional absolute path to a cursor-skills directory. If omitted, resolves next to the installed mcp-runrunit package.',
        },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_install_cursor_agents
   */
  {
    name: 'runrunit_install_cursor_agents',
    description:
      'Local install only: copies agent markdown from mcp-runrunit (cursor-agents/) into ~/.cursor/agents (flat files, preserves basename including .agent.md). Use dry_run:true first. NOT for compartilhar/dividir com o time via GitHub — use runrunit_share_cursor_agent for a PR. Optional agent_names, categories (platform/technology/utility), target, project_root, source_dir.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        dry_run: {
          type: 'boolean',
          description:
            'If true, only lists what would be copied (no writes). Recommended before first sync.',
        },
        agent_names: {
          type: 'array',
          items: { type: 'string' },
          description:
            'Optional agent ids or destination basenames (e.g. mentor, security-auditor.md). Intersects with categories when both are set.',
        },
        categories: {
          type: 'object',
          description:
            'Optional category filters (AND across dimensions). Example: { "utility": ["security"] }.',
          properties: {
            platform: { type: 'array', items: { type: 'string' } },
            technology: { type: 'array', items: { type: 'string' } },
            utility: { type: 'array', items: { type: 'string' } },
          },
        },
        target: {
          type: 'string',
          enum: ['global', 'project'],
          description:
            'global = ~/.cursor/agents (default). project = <project_root>/.cursor/agents — requires project_root when target is project.',
        },
        project_root: {
          type: 'string',
          description:
            'Absolute path to the project root when target is project. Ignored when target is global.',
        },
        source_dir: {
          type: 'string',
          description:
            'Optional absolute path to a cursor-agents directory. If omitted, resolves next to the installed mcp-runrunit package.',
        },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_discord_send_message
   */
  {
    name: 'runrunit_discord_send_message',
    description:
      'Send a message to a Discord channel. Use for execution history or notifications. Requires BOT_RUNRUNIT_REPORT and channel_id.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        channel_id: { type: 'string', description: 'Discord channel ID' },
        content: { type: 'string', description: 'Message text (max 2000 characters)' },
        task_id: { type: 'number', description: 'Optional Runrun.it task ID for context' },
        project_id: { type: 'number', description: 'Optional project ID for context' },
      },
      required: ['channel_id', 'content'],
    },
  },
  /**
   * @namedTools runrunit_discord_create_channel
   */
  {
    name: 'runrunit_discord_create_channel',
    description:
      "Create a text channel in the Discord server (guild) if not exists, use comparison with name 'Client 1' -> 'client-1' to avoid create duplicate channels. Use guild_id from env (DISCORD_GUILD_ID) or pass explicitly. One channel per client pattern.",
    inputSchema: {
      type: 'object' as const,
      properties: {
        name: {
          type: 'string',
          description:
            "Channel name (slug, e.g. client-name alaways for legible, ex: 'Client 1' -> 'client-1')",
        },
        guild_id: {
          type: 'string',
          description: 'Discord guild (server) ID (optional if DISCORD_GUILD_ID set)',
        },
        parent_id: { type: 'string', description: 'Category channel ID (optional)' },
        topic: { type: 'string', description: 'Channel topic (optional)' },
      },
      required: ['name'],
    },
  },
  /**
   * @namedTools runrunit_discord_list_channels
   */
  {
    name: 'runrunit_discord_list_channels',
    description:
      'List channels in the Discord server. Uses DISCORD_GUILD_ID or resolves from DISCORD_CHANNEL_ID.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        guild_id: { type: 'string', description: 'Discord guild ID (optional if env set)' },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_discord_get_or_create_channel
   */
  {
    name: 'runrunit_discord_get_or_create_channel',
    description:
      "Get or create a Discord text channel for a Runrun.it client (1 channel per client, use client_name always avaliable transform to slug. ex: 'Client 1' -> 'client-1'). Returns channel_id and channel_name. Use before runrunit_discord_send_message to ensure the channel exists.",
    inputSchema: {
      type: 'object' as const,
      properties: {
        client_id: { type: 'string', description: 'Runrun.it client ID (or number as string)' },
        client_name: {
          type: 'string',
          description: 'Client name (used for channel name if client_id not provided)',
        },
        guild_id: { type: 'string', description: 'Discord guild ID (optional)' },
      },
      required: [],
    },
  },
  /**
   * @namedTools runrunit_share_cursor_agent
   */
  {
    name: 'runrunit_share_cursor_agent',
    description:
      'Use when the user wants to share a Cursor agent with the team through GitHub (e.g. compartilhar agente com o time, dividir com o time, propor ao repositório, share agent with the team via PR). Opens a pull request with one markdown file from cursor-agents/. For copying agents into ~/.cursor/agents locally, use runrunit_install_cursor_agents instead. Requires GITHUB_TOKEN on the MCP server host only; owner, repo and base branch are auto-detected from git origin in project_root (env vars override). Never pass credentials via this tool.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        agent_name: {
          type: 'string',
          description:
            'Agent file name or stem (e.g. security-auditor or security-auditor.md) matching a file under cursor-agents/.',
        },
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to project root containing cursor-agents/. If omitted, walks up from cwd.',
        },
      },
      required: ['agent_name'],
    },
  },
  /**
   * @namedTools runrunit_share_cursor_skill
   */
  {
    name: 'runrunit_share_cursor_skill',
    description:
      'Primary tool when the user wants to share a Cursor skill with the team via GitHub: compartilhar skill, dividir com o time, propor ao repo, publicar skill para a equipe, share skill with the team, open a PR for teammates. Opens a pull request that adds or updates the full cursor-skills/{skill_name}/ folder (SKILL.md, rules/, templates/, scripts/, etc.) in one atomic commit. Do not use runrunit_install_cursor_skills for this — that only copies folders to local ~/.cursor/skills. Requires GITHUB_TOKEN on MCP host; repo identity and base branch auto-detected from project_root git origin (env overrides).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        skill_name: {
          type: 'string',
          description:
            'Folder name under cursor-skills/ (e.g. react-best-practices, comentar-task-runrunit). Matches the directory that contains SKILL.md.',
        },
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to project root containing cursor-skills/. If omitted, walks up from cwd.',
        },
      },
      required: ['skill_name'],
    },
  },
  /**
   * @namedTools runrunit_share_cursor_agent_bitbucket
   */
  {
    name: 'runrunit_share_cursor_agent_bitbucket',
    description:
      'Use when the user wants to share a Cursor agent with the team through Bitbucket (e.g. compartilhar agente com o time, dividir com o time, propor ao repositório, share agent with the team via PR). Opens a pull request with one markdown file from cursor-agents/. For copying agents into ~/.cursor/agents locally, use runrunit_install_cursor_agents instead. Requires BITBUCKET_USERNAME and BITBUCKET_APP_PASSWORD on the MCP server host; workspace, repo slug and base branch auto-detected from git origin in project_root (env vars override). Never pass credentials via this tool.',
    inputSchema: {
      type: 'object' as const,
      properties: {
        agent_name: {
          type: 'string',
          description:
            'Agent file name or stem (e.g. security-auditor or security-auditor.md) matching a file under cursor-agents/.',
        },
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to project root containing cursor-agents/. If omitted, walks up from cwd.',
        },
      },
      required: ['agent_name'],
    },
  },
  /**
   * @namedTools runrunit_share_cursor_skill_bitbucket
   */
  {
    name: 'runrunit_share_cursor_skill_bitbucket',
    description:
      'Primary tool when the user wants to share a Cursor skill with the team via Bitbucket: compartilhar skill, dividir com o time, propor ao repo, publicar skill para a equipe, share skill with the team, open a PR for teammates. Opens a pull request that adds or updates the full cursor-skills/{skill_name}/ folder (SKILL.md, rules/, templates/, scripts/, etc.) in one atomic commit. Do not use runrunit_install_cursor_skills for this — that only copies folders to local ~/.cursor/skills. Requires Bitbucket credentials on MCP host; repo identity and base branch auto-detected from project_root git origin (env overrides).',
    inputSchema: {
      type: 'object' as const,
      properties: {
        skill_name: {
          type: 'string',
          description:
            'Folder name under cursor-skills/ (e.g. react-best-practices, comentar-task-runrunit). Matches the directory that contains SKILL.md.',
        },
        project_root: {
          type: 'string',
          description:
            'Optional absolute path to project root containing cursor-skills/. If omitted, walks up from cwd.',
        },
      },
      required: ['skill_name'],
    },
  },
  ...GITHUB_WORKFLOW_TOOLS,
  ...REVIEW_QA_TOOLS,
];

function textContent(text: string): { type: 'text'; text: string }[] {
  return [{ type: 'text', text }];
}

/** Stages allowed when moving backward (return). Only these two are permitted. */
const ALLOWED_BACKWARD_STAGE_NAMES = ['task', 'blocked task'];

function resolveStageByName(
  stages: Array<{ id: number; name: string }>,
  name: string,
): number | null {
  const normalized = name.trim().toLowerCase();
  const exact = stages.find((s) => s.name.toLowerCase() === normalized);
  if (exact) return exact.id;
  const partial = stages.find(
    (s) => s.name.toLowerCase().includes(normalized) || normalized.includes(s.name.toLowerCase()),
  );
  return partial?.id ?? null;
}

type StageWithPosition = { id: number; name: string; position: number };

/**
 * Validates move: tasks must only advance. Backward move is allowed only to
 * "Task" or "Blocked Task" (impediment / not finished). Returns error message or null if allowed.
 */
function validateStageMove(
  currentStage: StageWithPosition,
  targetStage: StageWithPosition,
): string | null {
  if (currentStage.id === targetStage.id) {
    return 'Task is already in this stage. No move needed.';
  }
  const isForward = targetStage.position > currentStage.position;
  if (isForward) return null;
  const targetNameNorm = targetStage.name.trim().toLowerCase();
  const allowed = ALLOWED_BACKWARD_STAGE_NAMES.some(
    (n) => targetNameNorm === n || targetNameNorm.includes(n) || n.includes(targetNameNorm),
  );
  if (allowed) return null;
  return `Moving backward is only allowed to 'Task' or 'Blocked Task' (e.g. impediment). Cannot move from '${currentStage.name}' back to '${targetStage.name}'. Tasks should only advance stages.`;
}

/**
 * Cria e configura a instância do MCP Server com todas as tools Runrun.it.
 * Usado tanto pelo entry stdio (index.ts) quanto pelo servidor HTTP (server.ts).
 */
function parseStringArrayArg(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out = raw.map((x) => String(x).trim()).filter(Boolean);
  return out.length > 0 ? out : undefined;
}

function parseCategoryFilterArg(raw: unknown): CategoryFilter | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const filter: CategoryFilter = {
    platform: parseStringArrayArg(o.platform),
    technology: parseStringArrayArg(o.technology),
    utility: parseStringArrayArg(o.utility),
  };
  if (!filter.platform?.length && !filter.technology?.length && !filter.utility?.length) {
    return undefined;
  }
  return filter;
}

export function createMcpServer(): Server {
  const server = new Server(
    {
      name: 'mcp-runrunit',
      version: '1.0.0',
    },
    {
      capabilities: {
        tools: {},
      },
    },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS,
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;
    const a = (args || {}) as Record<string, unknown>;

    try {
      let result: unknown;

      switch (name) {
        case 'runrunit_list_projects': {
          const params = {
            client_id: a.client_id as number | undefined,
            project_group_id: a.project_group_id as number | undefined,
            is_closed: a.is_closed as boolean | undefined,
            is_active: a.is_active as boolean | undefined,
            page: a.page as number | undefined,
            limit: a.limit as number | undefined,
          };
          result = await projects.listProjects(params);
          break;
        }
        case 'runrunit_list_tasks': {
          const params = {
            ids: a.ids as string | undefined,
            user_id: a.user_id as string | undefined,
            follower_id: a.follower_id as string | undefined,
            responsible_id: a.responsible_id as string | undefined,
            assignee_id: a.assignee_id as string | undefined,
            filter_id: a.filter_id as number | string | undefined,
            board_stage_id: a.board_stage_id as number | undefined,
            project_id: a.project_id as number | undefined,
            is_closed: a.is_closed as boolean | undefined,
            is_working_on: a.is_working_on as boolean | undefined,
            sort: a.sort as string | undefined,
            sort_dir: a.sort_dir as 'asc' | 'desc' | undefined,
            page: a.page as number | undefined,
            limit: a.limit as number | undefined,
          };
          result = await tasks.listTasks(params);
          break;
        }
        case 'runrunit_list_task_filters':
          result = await tasks.listTaskFilters();
          break;
        case 'runrunit_list_board_stages':
          result = await tasks.listBoardStages(Number(a.board_id));
          break;
        case 'runrunit_move_task_stage': {
          const taskId = Number(a.task_id);
          const boardStageId = a.board_stage_id as number | undefined;
          const boardStageName = a.board_stage_name as string | undefined;
          if (
            (boardStageId == null || !Number.isInteger(boardStageId)) &&
            (boardStageName == null || String(boardStageName).trim() === '')
          ) {
            result = {
              error: 'Provide either board_stage_id or board_stage_name to move the task.',
              task_id: taskId,
            };
            break;
          }
          const task = (await tasks.getTask(taskId)) as {
            board_id?: number;
            board_stage_id?: number;
          };
          const boardId = task?.board_id;
          if (boardId == null || !Number.isInteger(boardId)) {
            result = {
              error:
                'Task has no board_id; cannot resolve or validate stage. Use board_stage_id from runrunit_list_board_stages.',
              task_id: taskId,
            };
            break;
          }
          const stagesRaw = (await tasks.listBoardStages(boardId)) as Array<{
            id?: number;
            name?: string;
            position?: number;
          }>;
          const stagesWithPosition: StageWithPosition[] = stagesRaw.map((s) => ({
            id: Number(s.id),
            name: String(s.name ?? ''),
            position: Number(s.position ?? 0),
          }));
          const stages = stagesWithPosition.map((s) => ({ id: s.id, name: s.name }));
          let targetStage: StageWithPosition | null = null;
          if (boardStageId != null && Number.isInteger(boardStageId)) {
            targetStage = stagesWithPosition.find((s) => s.id === boardStageId) ?? null;
            if (targetStage == null) {
              result = {
                error: `board_stage_id ${boardStageId} not found on this board. Use runrunit_list_board_stages to see valid stages.`,
                task_id: taskId,
                board_id: boardId,
              };
              break;
            }
          } else if (boardStageName != null && String(boardStageName).trim() !== '') {
            const resolvedId = resolveStageByName(stages, boardStageName);
            if (resolvedId == null) {
              result = {
                error: `No board stage matching '${boardStageName}'. Available stages: ${stages.map((s) => `${s.name} (id: ${s.id})`).join(', ')}`,
                task_id: taskId,
                board_id: boardId,
              };
              break;
            }
            targetStage = stagesWithPosition.find((s) => s.id === resolvedId) ?? null;
          }
          if (targetStage == null) {
            result = {
              error: 'Could not resolve target stage.',
              task_id: taskId,
            };
            break;
          }
          const currentStageId = task?.board_stage_id;
          const currentStage =
            currentStageId != null ? stagesWithPosition.find((s) => s.id === currentStageId) : null;
          if (currentStage == null) {
            result = await tasks.moveTask(taskId, targetStage.id);
            break;
          }
          const validationError = validateStageMove(currentStage, targetStage);
          if (validationError != null) {
            result = {
              error: validationError,
              task_id: taskId,
              current_stage: currentStage.name,
              target_stage: targetStage.name,
            };
            break;
          }
          result = await tasks.moveTask(taskId, targetStage.id);
          break;
        }
        case 'runrunit_get_task':
          result = await tasks.getTask(Number(a.id));
          break;
        case 'runrunit_get_task_description':
          result = await tasks.getTaskDescription(Number(a.task_id));
          break;
        case 'runrunit_list_subtasks':
          result = await tasks.listSubtasks(Number(a.task_id));
          break;
        case 'runrunit_create_task': {
          result = await tasks.createTask({
            task: {
              title: String(a.title),
              type_id: Number(a.type_id),
              ...(a.description != null && String(a.description).length > 0
                ? { description: String(a.description) }
                : {}),
              board_stage_id: Number(a.board_stage_id),
              board_name: String(a.board_name),
              board_stage_name: String(a.board_stage_name),
              project_id: a.project_id != null ? Number(a.project_id) : undefined,
              project_name: String(a.project_name),
              on_going: a.on_going as boolean | undefined,
              desired_date: a.desired_date != null ? String(a.desired_date) : undefined,
              desired_start_date:
                a.desired_start_date != null ? String(a.desired_start_date) : undefined,
              tag_list: a.tag_list != null ? String(a.tag_list) : undefined,
              assignments: a.assignments as
                | Array<{ assignee_id: string; team_id?: number }>
                | undefined,
            },
          });
          break;
        }
        case 'runrunit_update_task': {
          const taskPayload = taskUpdateToApiPayload(a.task as Record<string, unknown>);
          result = await tasks.updateTask(Number(a.id), { task: taskPayload });
          break;
        }
        case 'runrunit_delete_task':
          await tasks.deleteTask(Number(a.id));
          result = { deleted: true, id: a.id };
          break;
        case 'runrunit_create_workflow':
          result = await tasks.createWorkflow(Number(a.task_id));
          break;
        case 'runrunit_assignment_play':
          result = await tasks.assignmentPlay(Number(a.task_id), String(a.assignment_id));
          break;
        case 'runrunit_list_task_comments':
          result = await comments.listTaskComments(Number(a.task_id));
          break;
        case 'runrunit_get_comment':
          result = await comments.getComment(Number(a.id));
          break;
        case 'runrunit_create_comment':
          result = await comments.createComment({
            task_id: Number(a.task_id),
            text: taskCommentTextFromArgs(a),
          });
          break;
        case 'runrunit_update_comment':
          result = await comments.updateComment(Number(a.id), taskCommentTextFromArgs(a));
          break;
        case 'runrunit_delete_comment':
          await comments.deleteComment(Number(a.id));
          result = { deleted: true, id: a.id };
          break;
        case 'runrunit_comment_reaction':
          result = await comments.commentReaction(Number(a.comment_id), String(a.emoji));
          break;
        case 'runrunit_create_external_comment':
          result = await comments.createExternalComment(Number(a.task_id), String(a.text));
          break;
        case 'runrunit_suggest_devs_with_free_queue': {
          const params = {
            limit: a.limit as number | undefined,
            team_id: a.team_id as string | undefined,
            tribe_id: a.tribe_id as string | undefined,
            squad_id: a.squad_id as string | undefined,
            project_tag: a.project_tag as string | undefined,
            project_id: a.project_id as number | undefined,
            developer_ids: a.developer_ids as string[] | undefined,
            only_active_devs: a.only_active_devs as boolean | undefined,
            board_id: a.board_id as number | undefined,
            task_stage_ids: a.task_stage_ids as number[] | undefined,
            load_strategy: a.load_strategy as
              | 'tasks_and_time'
              | 'only_tasks'
              | 'only_time'
              | undefined,
            include_zero_tasks: a.include_zero_tasks as boolean | undefined,
            only_developers: a.only_developers as boolean | undefined,
          };
          result = await devSuggestions.suggestDevsWithFreeQueue(params);
          break;
        }
        case 'runrunit_project_detect_platform': {
          const taskId = Number(a.task_id);
          if (!Number.isInteger(taskId) || taskId < 1) {
            result = {
              detected: false,
              message: 'task_id deve ser um número inteiro positivo (ID da task no Runrun.it).',
            };
            break;
          }
          const task = (await tasks.getTask(taskId)) as Parameters<
            typeof detectPlatformFromTask
          >[0];
          const detected = detectPlatformFromTask(task);
          if (detected === null) {
            result = {
              detected: false,
              message:
                'Nenhuma plataforma conhecida encontrada nas tags da task. Adicione tags como node, react, python, php, go, rust, etc. na task no Runrun.it para identificar a plataforma.',
              task_id: taskId,
            };
          } else {
            result = {
              detected: true,
              platform: detected.platform,
              platform_label: detected.platformLabel,
              start_command: detected.startCommand,
              alternate_commands: detected.alternateCommands,
              package_manager: detected.packageManager,
              detected_by: detected.detectedBy,
              hint: detected.hint,
              task_id: taskId,
            };
          }
          break;
        }
        case 'runrunit_list_cursor_catalog': {
          const kindRaw = a.kind != null ? String(a.kind).trim() : '';
          const kind =
            kindRaw === 'skills' || kindRaw === 'agents' || kindRaw === 'all' ? kindRaw : 'all';
          result = listCursorCatalog({
            project_root: a.project_root != null ? String(a.project_root) : undefined,
            kind,
            platform: parseStringArrayArg(a.platform),
            technology: parseStringArrayArg(a.technology),
            utility: parseStringArrayArg(a.utility),
          });
          break;
        }
        case 'runrunit_get_pr_template': {
          const changeTypeRaw = a.change_type != null ? String(a.change_type).trim() : '';
          const changeType =
            changeTypeRaw === 'bug' ||
            changeTypeRaw === 'feature' ||
            changeTypeRaw === 'refactor' ||
            changeTypeRaw === 'docs' ||
            changeTypeRaw === 'layout'
              ? changeTypeRaw
              : undefined;
          const refsRaw = a.references;
          const references =
            refsRaw && typeof refsRaw === 'object' && !Array.isArray(refsRaw)
              ? {
                  task:
                    'task' in refsRaw && refsRaw.task != null ? String(refsRaw.task) : undefined,
                  figma:
                    'figma' in refsRaw && refsRaw.figma != null ? String(refsRaw.figma) : undefined,
                  document:
                    'document' in refsRaw && refsRaw.document != null
                      ? String(refsRaw.document)
                      : undefined,
                }
              : undefined;
          result = getPrTemplate({
            projectRoot: a.project_root != null ? String(a.project_root) : undefined,
            changeType,
            description: a.description != null ? String(a.description) : undefined,
            taskId: a.task_id != null ? String(a.task_id) : undefined,
            type: a.type != null ? String(a.type) : undefined,
            titleDescription: a.title_description != null ? String(a.title_description) : undefined,
            includeVisualEvidence:
              a.include_visual_evidence === undefined
                ? undefined
                : a.include_visual_evidence === true,
            references,
          });
          break;
        }
        case 'runrunit_install_cursor_skills': {
          const targetRaw = a.target != null ? String(a.target).trim() : '';
          const target = targetRaw === 'project' ? ('project' as const) : ('global' as const);
          result = installCursorSkills({
            dry_run: a.dry_run === true,
            skill_names: Array.isArray(a.skill_names)
              ? (a.skill_names as unknown[]).map((x) => String(x))
              : undefined,
            categories: parseCategoryFilterArg(a.categories),
            target,
            project_root: a.project_root != null ? String(a.project_root) : undefined,
            source_dir: a.source_dir != null ? String(a.source_dir) : undefined,
          });
          break;
        }
        case 'runrunit_install_cursor_agents': {
          const targetAgentsRaw = a.target != null ? String(a.target).trim() : '';
          const targetAgents =
            targetAgentsRaw === 'project' ? ('project' as const) : ('global' as const);
          result = installCursorAgents({
            dry_run: a.dry_run === true,
            agent_names: Array.isArray(a.agent_names)
              ? (a.agent_names as unknown[]).map((x) => String(x))
              : undefined,
            categories: parseCategoryFilterArg(a.categories),
            target: targetAgents,
            project_root: a.project_root != null ? String(a.project_root) : undefined,
            source_dir: a.source_dir != null ? String(a.source_dir) : undefined,
          });
          break;
        }
        case 'runrunit_discord_send_message': {
          result = await discord.sendMessage(String(a.channel_id), String(a.content), {
            taskId: a.task_id != null ? Number(a.task_id) : undefined,
            projectId: a.project_id != null ? Number(a.project_id) : undefined,
          });
          break;
        }
        case 'runrunit_discord_create_channel': {
          const guildId =
            (a.guild_id as string | undefined)?.trim() || (await discord.getDefaultGuildId());
          result = await discord.createChannel({
            name: String(a.name),
            guildId,
            parentId: (a.parent_id as string | undefined)?.trim() || undefined,
            topic: (a.topic as string | undefined)?.trim() || undefined,
          });
          break;
        }
        case 'runrunit_discord_list_channels': {
          const guildId =
            (a.guild_id as string | undefined)?.trim() || (await discord.getDefaultGuildId());
          result = await discord.listChannels(guildId);
          break;
        }
        case 'runrunit_discord_get_or_create_channel': {
          result = await discord.getOrCreateChannelForClient({
            clientId: (a.client_id as string | undefined)?.trim() || undefined,
            clientName: (a.client_name as string | undefined)?.trim() || undefined,
            guildId: (a.guild_id as string | undefined)?.trim() || undefined,
          });
          break;
        }
        case 'runrunit_share_cursor_agent': {
          result = await shareCursorAgent({
            agent_name: String(a.agent_name ?? ''),
            project_root: a.project_root != null ? String(a.project_root) : undefined,
          });
          break;
        }
        case 'runrunit_share_cursor_skill': {
          result = await shareCursorSkill({
            skill_name: String(a.skill_name ?? ''),
            project_root: a.project_root != null ? String(a.project_root) : undefined,
          });
          break;
        }
        case 'runrunit_share_cursor_agent_bitbucket': {
          result = await shareCursorAgentBitbucket({
            agent_name: String(a.agent_name ?? ''),
            project_root: a.project_root != null ? String(a.project_root) : undefined,
          });
          break;
        }
        case 'runrunit_share_cursor_skill_bitbucket': {
          result = await shareCursorSkillBitbucket({
            skill_name: String(a.skill_name ?? ''),
            project_root: a.project_root != null ? String(a.project_root) : undefined,
          });
          break;
        }
        case 'runrunit_commits_branches_prs':
        case 'runrunit_create_task_branch':
        case 'runrunit_format_commit_message':
        case 'runrunit_commit_per_file':
        case 'runrunit_check_pr':
        case 'runrunit_create_pr_github': {
          const github = runGithubWorkflowTool(name, a);
          result = github.handled ? github.result : { error: `Unknown tool: ${name}` };
          break;
        }
        case 'runrunit_prepare_code_review':
        case 'runrunit_record_code_review':
        case 'runrunit_qa_prepare':
        case 'runrunit_qa_plan':
        case 'runrunit_qa_record_step':
        case 'runrunit_qa_publish': {
          const reviewQa = await runReviewQaTool(name, a);
          result = reviewQa.handled ? reviewQa.result : { error: `Unknown tool: ${name}` };
          break;
        }
        default:
          return {
            content: textContent(`Unknown tool: ${name}`),
            isError: true,
          };
      }

      return {
        content: textContent(JSON.stringify(result, null, 2)),
      };
    } catch (err) {
      captureExceptionWithContext(err, {
        tags: {
          tool_name: name,
          error_kind: 'tool_execution',
          runtime_mode: process.env.MCP_RUNTIME_MODE ?? 'unknown',
        },
        extra: {
          toolArguments: args,
        },
      });

      const message =
        err instanceof ShareGithubConfigError || err instanceof ShareBitbucketConfigError
          ? err.message
          : err instanceof RunrunitAPIError
            ? `${err.message}${err.body ? ` ${JSON.stringify(err.body)}` : ''}`
            : err instanceof Error
              ? err.message
              : String(err);
      return {
        content: textContent(`Error: ${message}`),
        isError: true,
      };
    }
  });

  return server;
}
