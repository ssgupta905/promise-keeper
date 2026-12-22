/**
 * The handful of pieces both surfaces use: a work item link, a status lozenge, a confidence
 * lozenge, an error block and a money-with-evidence line.
 *
 * Every number the app shows is next to the work items it came from, so a reader can check it.
 */
import React from 'react';
import { Box, Inline, Lozenge, SectionMessage, Stack, Text, Link } from '@forge/react';
import type { Confidence } from '../core/types';
import type { PromiseView, ReasonView } from '../shared/view';

/** A work item key that opens the work item. Keys change per site, so they are never written down. */
export const WorkItemLink = ({ workItemKey }: { workItemKey: string }): JSX.Element => (
  <Link href={`/browse/${workItemKey}`} openNewTab>
    {workItemKey}
  </Link>
);

export const WorkItemKeys = ({ keys }: { keys: readonly string[] }): JSX.Element | null => {
  if (keys.length === 0) return null;
  // One flat row, with the separator as its own item, so the gap is the same on both sides of the
  // dot. Nesting the dot beside its link gave it 2px on the left and 4px on the right, which read
  // as "PROM-41· PROM-50".
  const items: JSX.Element[] = [];
  keys.forEach((key, index) => {
    if (index > 0) {
      items.push(
        <Text key={`between-${key}`} size="small" color="color.text.subtlest">
          ·
        </Text>,
      );
    }
    items.push(<WorkItemLink key={key} workItemKey={key} />);
  });
  return (
    <Inline space="space.075" shouldWrap alignBlock="center">
      {items}
    </Inline>
  );
};

export const StatusLozenge = ({ promise }: { promise: Pick<PromiseView, 'statusLabel' | 'appearance'> }): JSX.Element => (
  <Lozenge appearance={promise.appearance} isBold>
    {promise.statusLabel}
  </Lozenge>
);

const CONFIDENCE_APPEARANCE: Record<Confidence, 'success' | 'inprogress' | 'default'> = {
  HIGH: 'success',
  MEDIUM: 'inprogress',
  LOW: 'default',
};

const CONFIDENCE_TEXT: Record<Confidence, string> = { HIGH: 'High confidence', MEDIUM: 'Medium confidence', LOW: 'Low confidence' };

export const ConfidenceLozenge = ({ confidence }: { confidence: Confidence }): JSX.Element => (
  <Lozenge appearance={CONFIDENCE_APPEARANCE[confidence]}>{CONFIDENCE_TEXT[confidence]}</Lozenge>
);

/** One "why" line with the work items behind it. */
export const ReasonLine = ({ reason }: { reason: ReasonView }): JSX.Element => (
  <Stack space="space.025">
    <Text size="small">{reason.text}</Text>
    <WorkItemKeys keys={reason.keys} />
  </Stack>
);

/** Nothing is ever swallowed: every failure says what broke and what to do next. */
export const Problems = ({ problems, title = 'Some of this could not be read' }: { problems: readonly string[]; title?: string }): JSX.Element | null => {
  if (problems.length === 0) return null;
  return (
    <SectionMessage appearance="warning" title={title}>
      <Stack space="space.050">
        {problems.map((problem, index) => (
          <Text key={index} size="small">
            {problem}
          </Text>
        ))}
      </Stack>
    </SectionMessage>
  );
};

export const Failure = ({ message, hint }: { message: string; hint?: string }): JSX.Element => (
  <SectionMessage appearance="error" title="Promise Keeper could not finish that">
    <Stack space="space.050">
      <Text>{message}</Text>
      {hint ? <Text size="small">{hint}</Text> : null}
    </Stack>
  </SectionMessage>
);

export const Field = ({ label, children }: { label: string; children: React.ReactNode }): JSX.Element => (
  <Stack space="space.025">
    <Text size="small" color="color.text.subtlest">
      {label}
    </Text>
    {children}
  </Stack>
);

export const Card = ({ children }: { children: React.ReactNode }): JSX.Element => (
  <Box backgroundColor="elevation.surface.sunken" padding="space.150">
    {children}
  </Box>
);

export const VALUE_TYPES = [
  { label: 'New deal', value: 'NEW_DEAL' },
  { label: 'Renewal', value: 'RENEWAL' },
  { label: 'Expansion', value: 'EXPANSION' },
];

export const STRENGTHS = [
  { label: 'Commitment: we said we would do it', value: 'COMMITMENT' },
  { label: 'Roadmap: we said it is planned', value: 'ROADMAP' },
  { label: 'Intent: we said we would like to', value: 'INTENT' },
];
