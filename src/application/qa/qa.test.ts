import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, beforeEach } from 'vitest';
import { qaPlan } from './qa-plan.js';
import { qaRecordStep } from './qa-record-step.js';
import { planPath, printsDir, renderQaReport, type QaRecord } from './shared.js';
import type {
  GitCommitRecord,
  GitFileChange,
  GitWorkspacePort,
  OpenPullRequestInput,
} from '../../domain/github-workflow.js';

class InMemoryGitWorkspace implements GitWorkspacePort {
  branch: string | null = 'task_123';

  currentBranch(): string | null {
    return this.branch;
  }
  branchExists(): boolean {
    return false;
  }
  refExists(): boolean {
    return false;
  }
  checkoutNewBranch(): void {}
  checkoutExisting(): void {}
  listChanges(): GitFileChange[] {
    return [];
  }
  diffStat(): string {
    return '';
  }
  listCommits(): GitCommitRecord[] {
    return [];
  }
  headSha(): string | null {
    return 'sha123';
  }
  diffAgainst(): string {
    return '';
  }
  changedFilesAgainst(): string[] {
    return [];
  }
  commitFile(): void {}
  pushBranch(): void {}
  openPullRequest(_input: OpenPullRequestInput): string {
    return '';
  }
}

const git = new InMemoryGitWorkspace();

describe('qaPlan', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-qa-'));
    git.branch = 'task_123';
  });

  it('rejects checklist item without origin', () => {
    const result = qaPlan(
      {
        projectRoot: tmpDir,
        taskId: '123',
        plan: {
          task_number: '123',
          preview_url: 'https://preview.example',
          pull_request_url: 'https://github.com/example/repo/pull/2',
          checklist: [
            {
              id: 'cor-fundo',
              criterio: 'Fundo azul',
              tipo: 'visual',
            },
          ],
          roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['cor-fundo'] }],
        },
      },
      git,
    );
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('origem');
  });

  it('rejects roadmap step with unknown item', () => {
    const result = qaPlan(
      {
        projectRoot: tmpDir,
        taskId: '123',
        plan: {
          task_number: '123',
          preview_url: 'https://preview.example',
          pull_request_url: 'https://github.com/example/repo/pull/2',
          checklist: [
            {
              id: 'cor-fundo',
              criterio: 'Fundo azul',
              tipo: 'visual',
              origem: { type: 'briefing', value: 'briefing item 1' },
            },
          ],
          roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['fonte'] }],
        },
      },
      git,
    );
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('item_id desconhecido');
  });

  it('approves a valid plan with awaiting_approval', () => {
    const result = qaPlan(
      {
        projectRoot: tmpDir,
        taskId: '123',
        plan: {
          task_number: '123',
          preview_url: 'https://preview.example',
          pull_request_url: 'https://github.com/example/repo/pull/2',
          checklist: [
            {
              id: 'cor-fundo',
              criterio: 'Fundo azul',
              tipo: 'visual',
              origem: { type: 'briefing', value: 'briefing item 1' },
              viewports: ['desktop'],
            },
          ],
          roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['cor-fundo'] }],
        },
      },
      git,
    );
    expect(result.status).toBe('awaiting_approval');
    expect(fs.existsSync(planPath(tmpDir, '123'))).toBe(true);
  });

  it('rejects a visual failure without print', () => {
    qaPlan(
      {
        projectRoot: tmpDir,
        taskId: '123',
        plan: {
          task_number: '123',
          preview_url: 'https://preview.example',
          pull_request_url: 'https://github.com/example/repo/pull/2',
          checklist: [
            {
              id: 'cor-fundo',
              criterio: 'Fundo azul',
              tipo: 'visual',
              origem: { type: 'briefing', value: 'briefing item 1' },
            },
          ],
          roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['cor-fundo'] }],
        },
      },
      git,
    );
    const result = qaRecordStep(
      {
        projectRoot: tmpDir,
        taskId: '123',
        result: { item_id: 'cor-fundo', status: 'falha', resumo: 'cor errada' },
      },
      git,
    );
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('print');
  });

  it('records a step and points to publish when complete', () => {
    fs.mkdirSync(printsDir(tmpDir, '123'), { recursive: true });
    const printPath = path.join(printsDir(tmpDir, '123'), 'desktop.png');
    fs.writeFileSync(printPath, 'image');

    qaPlan(
      {
        projectRoot: tmpDir,
        taskId: '123',
        plan: {
          task_number: '123',
          preview_url: 'https://preview.example',
          pull_request_url: 'https://github.com/example/repo/pull/2',
          checklist: [
            {
              id: 'cor-fundo',
              criterio: 'Fundo azul',
              tipo: 'visual',
              origem: { type: 'briefing', value: 'briefing item 1' },
            },
          ],
          roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['cor-fundo'] }],
        },
      },
      git,
    );

    const result = qaRecordStep(
      {
        projectRoot: tmpDir,
        taskId: '123',
        result: {
          item_id: 'cor-fundo',
          status: 'ok',
          resumo: 'Cor igual ao briefing.',
          prints: [printPath],
        },
      },
      git,
    );
    expect(result.status).toBe('executed');
    expect(result.next_tool).toBe('runrunit_qa_publish');
  });
});

describe('renderQaReport', () => {
  it('includes failed items and image references', () => {
    const record: QaRecord = {
      task_number: '123',
      preview_url: 'https://preview.example',
      pull_request_url: 'https://github.com/example/repo/pull/2',
      round: 1,
      checklist: [
        {
          id: 'cor-fundo',
          criterio: 'Fundo azul',
          tipo: 'visual',
          origem: { type: 'briefing', value: 'Azul #000' },
        },
      ],
      roteiro: [{ passo: 1, url_ou_acao: 'abrir preview', item_ids: ['cor-fundo'] }],
      results: [
        {
          item_id: 'cor-fundo',
          status: 'falha',
          resumo: 'Cor diferente do briefing',
          esperado: 'Azul #000',
          encontrado: 'Vermelho',
          categoria: 'cor',
          severidade: 'alta',
          prints: ['qa/task_123/desktop.png'],
        },
      ],
      timestamp: new Date().toISOString(),
    };
    const markdown = renderQaReport(record);
    expect(markdown).toContain('Ajustes necessários');
    expect(markdown).toContain('Azul #000');
    expect(markdown).toContain('qa/task_123/desktop.png');
  });
});
