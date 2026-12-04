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
    expect(parseGitHubUrl('https://codeberg.org/a/b')).toBeNull();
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

describe('GitLab and Bitbucket links', () => {
  it('parses repository and branch links on each host', () => {
    expect(parseGitHubUrl('https://gitlab.com/group/project')).toEqual({ host: 'gitlab.com', owner: 'group', repo: 'project' });
    expect(parseGitHubUrl('https://gitlab.com/group/project/-/tree/dev')).toEqual({ host: 'gitlab.com', owner: 'group', repo: 'project', ref: 'dev' });
    expect(parseGitHubUrl('https://bitbucket.org/team/app/src/main')).toEqual({ host: 'bitbucket.org', owner: 'team', repo: 'app', ref: 'main' });
    expect(() => parseGitHubUrl('https://gitlab.com/group/project/tree/dev')).toThrow();
    expect(githubCloneDir({ host: 'gitlab.com', owner: 'g', repo: 'p' })).toMatch(/gitlab__g__p$/);
  });
});
