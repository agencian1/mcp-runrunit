import fs from 'node:fs';
import path from 'node:path';

export { errorMessage, rejected, requireProjectRoot } from '../github-workflow/shared.js';

export const REVIEW_DIR = '.runrunit';

export function reviewDir(projectRoot: string): string {
  return path.join(path.resolve(projectRoot), REVIEW_DIR, 'reviews');
}

export function taskReviewDir(projectRoot: string, taskNumber: string): string {
  return path.join(reviewDir(projectRoot), `task_${taskNumber}`);
}

export function latestReviewPath(projectRoot: string, taskNumber: string): string {
  return path.join(taskReviewDir(projectRoot, taskNumber), 'latest.json');
}

export function roundReviewPath(projectRoot: string, taskNumber: string, round: number): string {
  return path.join(taskReviewDir(projectRoot, taskNumber), `rodada-${round}.md`);
}

export function ensureReviewDir(projectRoot: string, taskNumber: string): void {
  fs.mkdirSync(taskReviewDir(projectRoot, taskNumber), { recursive: true });
}

export type ReviewFinding = {
  file?: string;
  line?: number;
  category: string;
  severity: 'bloqueante' | 'importante' | 'sugestao';
  problema: string;
  ajuste: string;
};

export type ReviewVeredict = 'approved' | 'changes_requested';

export type ReviewRecord = {
  task_number: string;
  head_sha: string;
  round: number;
  veredict: ReviewVeredict;
  findings: ReviewFinding[];
  timestamp: string;
};

export function readLatestReview(projectRoot: string, taskNumber: string): ReviewRecord | null {
  const file = latestReviewPath(projectRoot, taskNumber);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    return JSON.parse(raw) as ReviewRecord;
  } catch {
    return null;
  }
}

export function writeReviewRecord(
  projectRoot: string,
  taskNumber: string,
  record: ReviewRecord,
): void {
  ensureReviewDir(projectRoot, taskNumber);
  fs.writeFileSync(
    latestReviewPath(projectRoot, taskNumber),
    JSON.stringify(record, null, 2),
    'utf8',
  );
  fs.writeFileSync(
    roundReviewPath(projectRoot, taskNumber, record.round),
    renderReviewMarkdown(record),
    'utf8',
  );
}

export function renderReviewMarkdown(record: ReviewRecord): string {
  const lines: string[] = [
    `# Code review - rodada ${record.round} - task_${record.task_number}`,
    '',
    `- Veredito: ${record.veredict === 'approved' ? 'aprovado' : 'ajustes necessários'}`,
    `- HEAD: \`${record.head_sha}\``,
    `- Data: ${record.timestamp}`,
    '',
    '## Achados',
    '',
  ];

  if (record.findings.length === 0) {
    lines.push('Nenhum achado nesta rodada.');
  } else {
    for (const finding of record.findings) {
      lines.push(`### ${finding.severity.toUpperCase()} - ${finding.category}`);
      lines.push('');
      if (finding.file) {
        lines.push(`- **Arquivo:** ${finding.file}${finding.line ? `:${finding.line}` : ''}`);
      }
      lines.push(`- **Problema:** ${finding.problema}`);
      lines.push(`- **Ajuste:** ${finding.ajuste}`);
      lines.push('');
    }
  }

  lines.push('', '## Checklist de categorias', '');
  const checklist = [
    'Aderência ao briefing e ao escopo da task',
    'Lógica e bugs',
    'Segurança e exposição de dados',
    'Performance e chamadas desnecessárias',
    'Acessibilidade',
    'Padrões do projeto e consistência',
    'Testes',
  ];
  for (const item of checklist) {
    lines.push(`- [ ] ${item}`);
  }

  return lines.join('\n');
}

export function validateFindings(
  findings: unknown,
  changedFiles: string[],
): { findings: ReviewFinding[]; error?: string } {
  if (!Array.isArray(findings)) {
    return { findings: [], error: 'findings deve ser um array.' };
  }

  const safe: ReviewFinding[] = [];
  for (const item of findings) {
    if (!item || typeof item !== 'object') {
      return { findings: [], error: 'Cada item de findings deve ser um objeto.' };
    }
    const cast = item as Record<string, unknown>;
    const severity = cast.severity;
    if (severity !== 'bloqueante' && severity !== 'importante' && severity !== 'sugestao') {
      return { findings: [], error: 'severity deve ser bloqueante, importante ou sugestao.' };
    }
    const category = typeof cast.category === 'string' ? cast.category.trim() : '';
    if (!category) {
      return { findings: [], error: 'category é obrigatório.' };
    }
    const problema = typeof cast.problema === 'string' ? cast.problema.trim() : '';
    const ajuste = typeof cast.ajuste === 'string' ? cast.ajuste.trim() : '';
    if (!problema || !ajuste) {
      return { findings: [], error: 'problema e ajuste são obrigatórios.' };
    }
    const file = typeof cast.file === 'string' ? cast.file.trim() || undefined : undefined;
    if (file && !changedFiles.includes(file)) {
      return { findings: [], error: `file ${file} não está no diff desta revisão.` };
    }
    const line = typeof cast.line === 'number' ? cast.line : undefined;

    safe.push({ file, line, category, severity, problema, ajuste });
  }

  return { findings: safe };
}

export function computeVeredict(findings: ReviewFinding[]): ReviewVeredict {
  const blockingOrMajor = findings.some(
    (f) => f.severity === 'bloqueante' || f.severity === 'importante',
  );
  return blockingOrMajor ? 'changes_requested' : 'approved';
}
