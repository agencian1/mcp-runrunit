import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, beforeEach, vi } from 'vitest';
import { prepareCodeReview } from './prepare-code-review.js';
import { recordCodeReview } from './record-code-review.js';
import { latestReviewPath, readLatestReview, reviewDir, type ReviewRecord } from './shared.js';
import type {
  GitCommitRecord,
  GitFileChange,
  GitWorkspacePort,
  OpenPullRequestInput,
} from '../../domain/github-workflow.js';

class InMemoryGitWorkspace implements GitWorkspacePort {
  branch: string | null = 'task_123';
  refs = new Set<string>(['origin/development']);
  changes: GitFileChange[] = [];
  commits: GitCommitRecord[] = [];
  diff = 'diff content';
  diffFiles = ['src/app.ts'];
  headShaValue = 'sha123';

  currentBranch(): string | null {
    return this.branch;
  }
  branchExists(): boolean {
    return false;
  }
  refExists(_projectRoot: string, ref: string): boolean {
    return this.refs.has(ref);
  }
  checkoutNewBranch(): void {}
  checkoutExisting(): void {}
  listChanges(): GitFileChange[] {
    return this.changes;
  }
  diffStat(): string {
    return '';
  }
  listCommits(): GitCommitRecord[] {
    return this.commits;
  }
  headSha(): string | null {
    return this.headShaValue;
  }
  diffAgainst(): string {
    return this.diff;
  }
  changedFilesAgainst(): string[] {
    return this.diffFiles;
  }
  commitFile(): void {}
  pushBranch(): void {}
  openPullRequest(_input: OpenPullRequestInput): string {
    return 'https://github.com/example/repo/pull/1';
  }
}

const git = new InMemoryGitWorkspace();

vi.mock('../tasks.js', () => ({
  getTask: vi.fn().mockResolvedValue({ title: 'Task 123', description: 'briefing' }),
  getTaskDescription: vi.fn().mockResolvedValue({ description: 'rich description' }),
}));

describe('prepareCodeReview', () => {
  it('rejects when project_root is missing', async () => {
    const result = await prepareCodeReview({}, git);
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('project_root');
  });

  it('rejects when not on a task branch', async () => {
    git.branch = 'main';
    const result = await prepareCodeReview({ projectRoot: '/tmp' }, git);
    expect(result.status).toBe('rejected');
    git.branch = 'task_123';
  });

  it('rejects with uncommitted changes', async () => {
    git.changes = [{ path: 'src/app.ts', status: ' M', untracked: false }];
    const result = await prepareCodeReview({ projectRoot: '/tmp' }, git);
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('não commitadas');
    git.changes = [];
  });
});

describe('recordCodeReview', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-review-'));
    git.headShaValue = 'sha123';
    git.branch = 'task_123';
  });

  it('approves when only suggestions are present', () => {
    const result = recordCodeReview(
      {
        projectRoot: tmpDir,
        taskId: '123',
        findings: [
          {
            file: 'src/app.ts',
            category: 'padroes',
            severity: 'sugestao',
            problema: 'nome de variável pode ser mais descritivo',
            ajuste: 'renomear para cartTotal',
          },
        ],
      },
      git,
    );
    expect(result.status).toBe('executed');
    expect(result.veredict).toBe('approved');
    expect(result.next_tool).toBe('runrunit_create_pr_github');
    const record = readLatestReview(tmpDir, '123');
    expect(record?.veredict).toBe('approved');
  });

  it('requests changes for important finding', () => {
    const result = recordCodeReview(
      {
        projectRoot: tmpDir,
        taskId: '123',
        findings: [
          {
            file: 'src/app.ts',
            category: 'seguranca',
            severity: 'importante',
            problema: 'token logado',
            ajuste: 'remover console.log',
          },
        ],
      },
      git,
    );
    expect(result.status).toBe('executed');
    expect(result.veredict).toBe('changes_requested');
    expect(result.next_tool).toBe('runrunit_commit_per_file');
  });

  it('rejects finding for file outside the diff', () => {
    const result = recordCodeReview(
      {
        projectRoot: tmpDir,
        taskId: '123',
        findings: [
          {
            file: 'src/outside.ts',
            category: 'logica',
            severity: 'sugestao',
            problema: 'x',
            ajuste: 'y',
          },
        ],
      },
      git,
    );
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('não está no diff');
  });

  it('rejects after max rounds', () => {
    fs.mkdirSync(path.join(reviewDir(tmpDir), 'task_123'), { recursive: true });
    fs.writeFileSync(
      latestReviewPath(tmpDir, '123'),
      JSON.stringify(
        {
          task_number: '123',
          head_sha: 'sha123',
          round: 5,
          veredict: 'changes_requested',
          findings: [],
          timestamp: new Date().toISOString(),
        } as ReviewRecord,
        null,
        2,
      ),
      'utf8',
    );
    const result = recordCodeReview({ projectRoot: tmpDir, taskId: '123', findings: [] }, git);
    expect(result.status).toBe('rejected');
    expect(result.summary).toContain('Limite');
  });
});
