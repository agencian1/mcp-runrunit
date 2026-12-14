import fs from 'node:fs';
import path from 'node:path';

export { errorMessage, rejected, requireProjectRoot } from '../github-workflow/shared.js';

export const QA_DIR = '.runrunit';

export type QaItemOrigin = {
  type: 'briefing' | 'imagem';
  value: string;
};

export type QaItem = {
  id: string;
  criterio: string;
  origem: QaItemOrigin;
  tipo: 'visual' | 'conteudo' | 'funcional';
  viewports?: string[];
};

export type QaStep = {
  passo: number;
  url_ou_acao: string;
  item_ids: string[];
};

export type QaStepResult = {
  item_id: string;
  status: 'ok' | 'falha' | 'bloqueado';
  resumo: string;
  esperado?: string;
  encontrado?: string;
  categoria?:
    | 'elemento_ausente'
    | 'cor'
    | 'espacamento'
    | 'posicionamento'
    | 'tipografia'
    | 'conteudo'
    | 'funcional';
  severidade?: 'baixa' | 'media' | 'alta';
  prints: string[];
};

export type QaPlan = {
  task_number: string;
  preview_url: string;
  pull_request_url: string;
  checklist: QaItem[];
  roteiro: QaStep[];
};

export type QaRecord = {
  task_number: string;
  preview_url: string;
  pull_request_url: string;
  round: number;
  checklist: QaItem[];
  roteiro: QaStep[];
  results: QaStepResult[];
  timestamp: string;
};

export function qaDir(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), QA_DIR, 'qa');
}

export function taskQaDir(projectRoot: string, taskNumber: string): string {
  return path.join(qaDir(projectRoot), `task_${taskNumber}`);
}

export function referencesDir(projectRoot: string, taskNumber: string): string {
  return path.join(taskQaDir(projectRoot, taskNumber), 'referencias');
}

export function printsDir(projectRoot: string, taskNumber: string): string {
  return path.join(taskQaDir(projectRoot, taskNumber), 'prints');
}

export function planPath(projectRoot: string, taskNumber: string): string {
  return path.join(taskQaDir(projectRoot, taskNumber), 'plan.json');
}

export function stepsPath(projectRoot: string, taskNumber: string): string {
  return path.join(taskQaDir(projectRoot, taskNumber), 'steps.json');
}

export function reportPath(projectRoot: string, taskNumber: string): string {
  return path.join(taskQaDir(projectRoot, taskNumber), 'relatorio.md');
}

export function ensureQaDirs(projectRoot: string, taskNumber: string): void {
  fs.mkdirSync(referencesDir(projectRoot, taskNumber), { recursive: true });
  fs.mkdirSync(printsDir(projectRoot, taskNumber), { recursive: true });
}

export function readPlan(projectRoot: string, taskNumber: string): QaPlan | null {
  const file = planPath(projectRoot, taskNumber);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as QaPlan;
  } catch {
    return null;
  }
}

export function readSteps(projectRoot: string, taskNumber: string): QaRecord | null {
  const file = stepsPath(projectRoot, taskNumber);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as QaRecord;
  } catch {
    return null;
  }
}

export function writePlan(projectRoot: string, plan: QaPlan): void {
  ensureQaDirs(projectRoot, plan.task_number);
  fs.writeFileSync(planPath(projectRoot, plan.task_number), JSON.stringify(plan, null, 2), 'utf8');
}

export function writeSteps(projectRoot: string, record: QaRecord): void {
  ensureQaDirs(projectRoot, record.task_number);
  fs.writeFileSync(
    stepsPath(projectRoot, record.task_number),
    JSON.stringify(record, null, 2),
    'utf8',
  );
}

export function parseQaPlan(input: unknown): { plan: QaPlan; error?: string } {
  if (!input || typeof input !== 'object') {
    return { plan: undefined as unknown as QaPlan, error: 'Payload inválido.' };
  }
  const cast = input as Record<string, unknown>;
  const taskNumber = typeof cast.task_number === 'string' ? cast.task_number.trim() : '';
  const previewUrl = typeof cast.preview_url === 'string' ? cast.preview_url.trim() : '';
  const pullRequestUrl =
    typeof cast.pull_request_url === 'string' ? cast.pull_request_url.trim() : '';
  const rawChecklist = cast.checklist;
  const rawRoteiro = cast.roteiro;

  if (!taskNumber)
    return { plan: undefined as unknown as QaPlan, error: 'task_number é obrigatório.' };
  if (!previewUrl)
    return { plan: undefined as unknown as QaPlan, error: 'preview_url é obrigatório.' };
  if (!pullRequestUrl)
    return { plan: undefined as unknown as QaPlan, error: 'pull_request_url é obrigatório.' };
  if (!Array.isArray(rawChecklist) || rawChecklist.length === 0) {
    return {
      plan: undefined as unknown as QaPlan,
      error: 'checklist deve ser um array com pelo menos um item.',
    };
  }
  if (!Array.isArray(rawRoteiro) || rawRoteiro.length === 0) {
    return {
      plan: undefined as unknown as QaPlan,
      error: 'roteiro deve ser um array com pelo menos um passo.',
    };
  }

  const checklist: QaItem[] = [];
  const itemIds = new Set<string>();
  for (const raw of rawChecklist) {
    if (!raw || typeof raw !== 'object') {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'Cada item do checklist deve ser um objeto.',
      };
    }
    const item = raw as Record<string, unknown>;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    const criterio = typeof item.criterio === 'string' ? item.criterio.trim() : '';
    const tipo = item.tipo;
    const origem = item.origem;
    if (!id) return { plan: undefined as unknown as QaPlan, error: 'Todo item precisa de id.' };
    if (!criterio)
      return { plan: undefined as unknown as QaPlan, error: 'Todo item precisa de criterio.' };
    if (tipo !== 'visual' && tipo !== 'conteudo' && tipo !== 'funcional') {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'tipo deve ser visual, conteudo ou funcional.',
      };
    }
    if (!origem || typeof origem !== 'object' || (!('type' in origem) && !('value' in origem))) {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'Todo item precisa de origem com type e value.',
      };
    }
    const originObj = origem as Record<string, unknown>;
    const originType = originObj.type;
    if (originType !== 'briefing' && originType !== 'imagem') {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'origem.type deve ser briefing ou imagem.',
      };
    }
    const originValue = typeof originObj.value === 'string' ? originObj.value.trim() : '';
    if (!originValue)
      return { plan: undefined as unknown as QaPlan, error: 'origem.value é obrigatório.' };

    if (itemIds.has(id)) {
      return { plan: undefined as unknown as QaPlan, error: `id duplicado no checklist: ${id}.` };
    }
    itemIds.add(id);

    const viewports = Array.isArray(item.viewports)
      ? item.viewports.filter((v) => typeof v === 'string').map((v) => String(v))
      : undefined;

    checklist.push({
      id,
      criterio,
      origem: { type: originType, value: originValue },
      tipo,
      viewports,
    });
  }

  const roteiro: QaStep[] = [];
  for (const raw of rawRoteiro) {
    if (!raw || typeof raw !== 'object') {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'Cada passo do roteiro deve ser um objeto.',
      };
    }
    const step = raw as Record<string, unknown>;
    const passo = typeof step.passo === 'number' ? step.passo : Number(step.passo);
    const urlOuAcao = typeof step.url_ou_acao === 'string' ? step.url_ou_acao.trim() : '';
    const ids = Array.isArray(step.item_ids) ? step.item_ids : [];
    if (!Number.isFinite(passo) || passo < 1) {
      return { plan: undefined as unknown as QaPlan, error: 'passo deve ser um número positivo.' };
    }
    if (!urlOuAcao)
      return { plan: undefined as unknown as QaPlan, error: 'url_ou_acao é obrigatório.' };
    if (!Array.isArray(ids) || ids.length === 0) {
      return {
        plan: undefined as unknown as QaPlan,
        error: 'item_ids deve ser um array com pelo menos um id.',
      };
    }
    for (const id of ids) {
      if (!itemIds.has(String(id))) {
        return {
          plan: undefined as unknown as QaPlan,
          error: `item_id desconhecido no roteiro: ${id}.`,
        };
      }
    }
    roteiro.push({ passo, url_ou_acao: urlOuAcao, item_ids: ids.map((id) => String(id)) });
  }

  return {
    plan: {
      task_number: taskNumber,
      preview_url: previewUrl,
      pull_request_url: pullRequestUrl,
      checklist,
      roteiro,
    },
  };
}

export function parseStepResult(
  input: unknown,
  validItemIds: Set<string>,
): { result: QaStepResult; error?: string } {
  if (!input || typeof input !== 'object') {
    return { result: undefined as unknown as QaStepResult, error: 'Payload inválido.' };
  }
  const cast = input as Record<string, unknown>;
  const itemId = typeof cast.item_id === 'string' ? cast.item_id.trim() : '';
  const status = cast.status;
  const resumo = typeof cast.resumo === 'string' ? cast.resumo.trim() : '';

  if (!itemId)
    return { result: undefined as unknown as QaStepResult, error: 'item_id é obrigatório.' };
  if (!validItemIds.has(itemId))
    return {
      result: undefined as unknown as QaStepResult,
      error: `item_id ${itemId} não existe no plano.`,
    };
  if (status !== 'ok' && status !== 'falha' && status !== 'bloqueado') {
    return {
      result: undefined as unknown as QaStepResult,
      error: 'status deve ser ok, falha ou bloqueado.',
    };
  }
  if (!resumo)
    return { result: undefined as unknown as QaStepResult, error: 'resumo é obrigatório.' };

  const prints = Array.isArray(cast.prints)
    ? cast.prints.filter((p) => typeof p === 'string').map((p) => String(p))
    : [];
  if (status === 'falha' && prints.length === 0) {
    return {
      result: undefined as unknown as QaStepResult,
      error: 'Falha visual exige pelo menos um print.',
    };
  }

  const esperado =
    typeof cast.esperado === 'string' ? cast.esperado.trim() || undefined : undefined;
  const encontrado =
    typeof cast.encontrado === 'string' ? cast.encontrado.trim() || undefined : undefined;
  const categoria = cast.categoria;
  const validCategories = [
    'elemento_ausente',
    'cor',
    'espacamento',
    'posicionamento',
    'tipografia',
    'conteudo',
    'funcional',
  ];
  if (categoria !== undefined && !validCategories.includes(categoria as string)) {
    return { result: undefined as unknown as QaStepResult, error: 'categoria inválida.' };
  }
  const severidade = cast.severidade;
  if (
    severidade !== undefined &&
    severidade !== 'baixa' &&
    severidade !== 'media' &&
    severidade !== 'alta'
  ) {
    return {
      result: undefined as unknown as QaStepResult,
      error: 'severidade deve ser baixa, media ou alta.',
    };
  }

  return {
    result: {
      item_id: itemId,
      status,
      resumo,
      esperado,
      encontrado,
      categoria: categoria as QaStepResult['categoria'],
      severidade: severidade as QaStepResult['severidade'],
      prints,
    },
  };
}

export function renderQaReport(record: QaRecord): string {
  const lines: string[] = [
    `# QA - task_${record.task_number}`,
    '',
    `- Preview: ${record.preview_url}`,
    `- PR: ${record.pull_request_url}`,
    `- Data: ${record.timestamp}`,
    '',
    '## Resumo',
    '',
  ];

  const ok = record.results.filter((r) => r.status === 'ok').length;
  const falhas = record.results.filter((r) => r.status === 'falha').length;
  const bloqueados = record.results.filter((r) => r.status === 'bloqueado').length;
  lines.push(`- Aprovados: ${ok}`);
  lines.push(`- Falhas: ${falhas}`);
  lines.push(`- Bloqueados: ${bloqueados}`);
  lines.push('');

  lines.push(
    '## Tabela de validações',
    '',
    '| Critério | Tipo | Status | Resumo |',
    '| --- | --- | --- | --- |',
  );
  for (const item of record.checklist) {
    const result = record.results.find((r) => r.item_id === item.id);
    const status = result?.status ?? 'não avaliado';
    const resumo = result?.resumo ?? '-';
    lines.push(`| ${item.criterio} | ${item.tipo} | ${status} | ${resumo} |`);
  }
  lines.push('');

  const failed = record.results.filter((r) => r.status === 'falha' || r.status === 'bloqueado');
  if (failed.length > 0) {
    lines.push('## Ajustes necessários', '');
    for (const result of failed) {
      const item = record.checklist.find((i) => i.id === result.item_id)!;
      lines.push(`### ${item.criterio}`, '');
      lines.push(`- **Status:** ${result.status}`);
      if (result.categoria) lines.push(`- **Categoria:** ${result.categoria}`);
      if (result.severidade) lines.push(`- **Severidade:** ${result.severidade}`);
      if (result.esperado) lines.push(`- **Esperado:** ${result.esperado}`);
      if (result.encontrado) lines.push(`- **Encontrado:** ${result.encontrado}`);
      for (const print of result.prints) {
        lines.push(`- **Print:** ${print}`);
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

export function resolveReferencePath(
  projectRoot: string,
  taskNumber: string,
  fileName: string,
): string {
  return path.join(referencesDir(projectRoot, taskNumber), sanitizeFileName(fileName));
}

export function resolvePrintPath(
  projectRoot: string,
  taskNumber: string,
  fileName: string,
): string {
  return path.join(printsDir(projectRoot, taskNumber), sanitizeFileName(fileName));
}

function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function prNumberFromUrl(url: string): number | null {
  const match = url.match(/\/pull\/(\d+)(?:\/|$)/);
  return match ? Number(match[1]) : null;
}

export function prCommentImageUrl(
  owner: string,
  repo: string,
  branch: string,
  qaBranch: string,
  fileName: string,
): string {
  const base = `https://github.com/${owner}/${repo}/blob/${qaBranch}/${fileName}?raw=true`;
  return base;
}
