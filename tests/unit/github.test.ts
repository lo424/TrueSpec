import { describe, expect, it } from 'vitest';
import { githubCloneDir, parseGitHubUrl } from '@kiroproof/core';

describe('GitHub links', () => {
  it('parses repository and branch links', () => {
    expect(parseGitHubUrl('https://github.com/octocat/Hello-World')).toEqual({ owner: 'octocat', repo: 'Hello-World' });
    expect(parseGitHubUrl('https://github.com/octocat/Hello-World.git')).toEqual({ owner: 'octocat', repo: 'Hello-World' });
    expect(parseGitHubUrl('https://www.github.com/a/b/tree/feature/x')).toEqual({ owner: 'a', repo: 'b', ref: 'feature/x' });
  });

  it('treats non-GitHub input as a folder path (null)', () => {
    expect(parseGitHubUrl('C:/code/app')).toBeNull();
    expect(parseGitHubUrl('http://github.com/a/b')).toBeNull();
    expect(parseGitHubUrl('https://gitlab.com/a/b')).toBeNull();
    expect(parseGitHubUrl('https://github.com.evil.example/a/b')).toBeNull();
  });

  it('rejects credentials, odd paths and unsafe branch names', () => {
    expect(() => parseGitHubUrl('https://user:pw@github.com/a/b')).toThrow(/credentials/);
    expect(() => parseGitHubUrl('https://github.com/a')).toThrow();
    expect(() => parseGitHubUrl('https://github.com/a/../b')).toThrow();
    expect(() => parseGitHubUrl('https://github.com/a/b/blob/main/x')).toThrow();
    expect(() => parseGitHubUrl('https://github.com/a/b/tree/--upload-pack=x')).toThrow();
    expect(() => parseGitHubUrl('https://github.com/a/b/tree/a..b')).toThrow();
  });

  it('clones into a predictable folder under KIROPROOF_HOME', () => {
    expect(githubCloneDir({ owner: 'a', repo: 'b', ref: 'feat/x' })).toMatch(/repos[\\/]a__b__feat_x$/);
  });
});
