import type { Locator as PwLocator, Page } from 'playwright';
import type { Locator } from '@kiroproof/core';

type AriaRole = Parameters<Page['getByRole']>[0];

/** Converts a config locator into a Playwright locator. Structured locators map to accessible queries. */
export function toLocator(page: Page, spec: Locator): PwLocator {
  if (typeof spec === 'string') return page.locator(spec);
  if ('role' in spec) {
    return page.getByRole(spec.role as AriaRole, {
      ...(spec.name !== undefined ? { name: spec.name } : {}),
      ...(spec.exact !== undefined ? { exact: spec.exact } : {}),
    });
  }
  if ('label' in spec) return page.getByLabel(spec.label, spec.exact !== undefined ? { exact: spec.exact } : {});
  if ('testId' in spec) return page.getByTestId(spec.testId);
  if ('text' in spec) return page.getByText(spec.text, spec.exact !== undefined ? { exact: spec.exact } : {});
  return page.getByPlaceholder(spec.placeholder);
}

export function describeLocator(spec: Locator): string {
  if (typeof spec === 'string') return spec;
  if ('role' in spec) return `role=${spec.role}${spec.name !== undefined ? `[name="${spec.name}"]` : ''}`;
  if ('label' in spec) return `label "${spec.label}"`;
  if ('testId' in spec) return `testId "${spec.testId}"`;
  if ('text' in spec) return `text "${spec.text}"`;
  return `placeholder "${spec.placeholder}"`;
}

/** True when the target looks like a credential field; its fill value is then masked in reports. */
export function looksSensitive(spec: Locator): boolean {
  return /pass(word)?|secret|token|api[-_ ]?key|pin\b|otp|cvv|card/i.test(describeLocator(spec));
}
