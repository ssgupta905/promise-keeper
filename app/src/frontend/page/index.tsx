/**
 * The Promise Keeper page: two tabs, Promises and Get started.
 *
 * The tab panels unmount when the tab changes, so a tab never shows what it read when the page
 * first loaded.
 */
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DynamicTable,
  EmptyState,
  Heading,
  Inline,
  Label,
  Lozenge,
  LoadingButton,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Strong,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
  TextArea,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { Card, ConfidenceLozenge, Failure, Field, Problems, StatusLozenge, WorkItemLink } from '../common';
import { formatMoment } from '../../core/dates';
import type { OverviewView, PromiseView } from '../../shared/view';

/**
 * This component runs in the reader's browser, so it can read their time zone. When the sandbox
 * gives us one we show their own clock; when it does not, or when it only knows UTC, we show UTC
 * and say so, rather than printing a UTC time as if it were theirs.
 */
function whenRechecked(iso: string): string {
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {
    zone = '';
  }
  const known = zone !== '' && zone !== 'UTC' && zone !== 'Etc/UTC';
  return formatMoment(iso, known ? 'local' : 'utc');
}

interface SeedView {
  spaceKey: string;
  step: string;
  created: number;
  notes: string[];
  flat: boolean;
  parentTypeName: string;
  childTypeName: string;
  priorityName?: string;
  keys: Record<string, string>;
}

interface StartedView {
  schema: { ok: boolean; error?: string; operations?: string[] };
  counts: { promises: number; customers: number; forecasts: number };
  spaces: Array<{ key: string; name: string }>;
  spacesError?: string;
  suggestedSpace?: string;
  seed?: SeedView;
}

const Stat = ({ label, value, hint }: { label: string; value: string; hint?: string }): JSX.Element => (
  <Card>
    <Stack space="space.050">
      <Text size="small" color="color.text.subtlest">
        {label}
      </Text>
      <Heading size="medium">{value}</Heading>
      {hint ? (
        <Text size="small" color="color.text.subtle">
          {hint}
        </Text>
      ) : null}
    </Stack>
  </Card>
);

const PromiseRows = ({ promises }: { promises: PromiseView[] }) =>
  promises.map((promise) => ({
    key: promise.id,
    cells: [
      { key: `status-${promise.id}`, content: <StatusLozenge promise={promise} /> },
      {
        key: `customer-${promise.id}`,
        content: (
          <Stack space="space.025">
            <Text weight="semibold">{promise.customerName}</Text>
            <Text size="small" color="color.text.subtle" maxLines={2}>
              {promise.wording}
            </Text>
          </Stack>
        ),
      },
      { key: `value-${promise.id}`, content: <Text>{promise.valueText}</Text> },
      {
        key: `date-${promise.id}`,
        content: (
          <Stack space="space.025">
            <Text>{promise.promisedDateLabel}</Text>
            {promise.daysLate > 0 ? (
              <Text size="small" color="color.text.subtle">
                {promise.status === 'AT_RISK'
                  ? `forecast ${promise.daysLate} day${promise.daysLate === 1 ? '' : 's'} later`
                  : `${promise.daysLate} day${promise.daysLate === 1 ? '' : 's'} late`}
              </Text>
            ) : null}
          </Stack>
        ),
      },
      {
        key: `work-${promise.id}`,
        content: (
          <Stack space="space.025">
            <WorkItemLink workItemKey={promise.workItemKey} />
            <Text size="small" color="color.text.subtle" maxLines={2}>
              {promise.workItemSummary}
            </Text>
          </Stack>
        ),
      },
      {
        key: `why-${promise.id}`,
        content: (
          <Stack space="space.025">
            {promise.reasons.slice(0, 2).map((reason, index) => (
              <Text key={index} size="small">
                {reason}
              </Text>
            ))}
          </Stack>
        ),
      },
    ],
  }));

const PROMISE_HEAD = {
  cells: [
    { key: 'status', content: 'Status', width: 10 },
    { key: 'customer', content: 'Customer and promise', width: 26 },
    { key: 'value', content: 'Money', width: 10 },
    { key: 'date', content: 'Promised', width: 12 },
    { key: 'work', content: 'Work item', width: 14 },
    { key: 'why', content: 'Why', width: 28 },
  ],
};

/**
 * Promises whose work item Jira will not return, each with a way out.
 *
 * Deleting the work item a promise hangs on used to leave the promise stranded: it scored to
 * nothing, so it showed up in no list and no total, and the only thing the page could do was warn
 * about it on every load. The panel that normally removes a promise lives on the work item, which
 * no longer exists. This is the way out of that.
 */
const UnreadablePromises = ({
  rows,
  onRemoved,
}: {
  rows: OverviewView['unreadable'];
  onRemoved: (overview: OverviewView) => void;
}): JSX.Element | null => {
  const [removing, setRemoving] = useState<string>();
  const [failure, setFailure] = useState<string>();
  if (rows.length === 0) return null;

  const remove = async (promiseId: string): Promise<void> => {
    setRemoving(promiseId);
    setFailure(undefined);
    try {
      const response = (await invoke('removeUnreadablePromise', { promiseId })) as {
        ok: boolean;
        error?: string;
        overview?: OverviewView;
      };
      if (response.ok && response.overview) onRemoved(response.overview);
      else setFailure(response.error ?? 'That promise could not be removed.');
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRemoving(undefined);
    }
  };

  return (
    <SectionMessage appearance="warning" title="Some promises point at work that is no longer there">
      <Stack space="space.150">
        <Text size="small">
          The work item behind each of these could not be read from Jira. It may have been deleted, or you may not have
          permission to see it. They count towards no total until that is sorted out.
        </Text>
        {rows.map((row) => (
          <Stack key={row.id} space="space.050">
            <Text size="small">
              <Strong>{row.customerName}</Strong> · {row.valueText} · promised {row.promisedDateLabel} · {row.workItemKey}
            </Text>
            <Text size="small" color="color.text.subtle">
              {row.wording}
            </Text>
            <Box>
              <LoadingButton
                appearance="subtle"
                isLoading={removing === row.id}
                onClick={() => void remove(row.id)}
              >
                Remove this promise
              </LoadingButton>
            </Box>
          </Stack>
        ))}
        {failure ? <Problems problems={[failure]} title="That did not work" /> : null}
      </Stack>
    </SectionMessage>
  );
};

const PromisesTab = (): JSX.Element => {
  const [overview, setOverview] = useState<OverviewView>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      setOverview((await invoke('getOverview')) as OverviewView);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (failure) {
    return (
      <Stack space="space.150">
        <Failure message={failure} hint="Open Get started and check that the storage schema is applied." />
        <Box>
          <Button onClick={() => void load()}>Recheck now</Button>
        </Box>
      </Stack>
    );
  }
  if (!overview) return <Spinner label="Rechecking every promise" />;

  const kept = overview.keptVsBroken;
  const hasAny = overview.promises.length + overview.closed.length > 0;

  if (!hasAny) {
    return (
      <Stack space="space.200">
        <UnreadablePromises rows={overview.unreadable} onRemoved={setOverview} />
        <EmptyState
          header="No promises recorded yet"
          description="Open a work item, expand the Promise Keeper panel and add the promise it keeps. Or load the demo workspace from Get started to see the whole journey."
        />
      </Stack>
    );
  }

  return (
    <Stack space="space.300">
      <UnreadablePromises rows={overview.unreadable} onRemoved={setOverview} />
      <Problems problems={overview.problems} />
      <Inline space="space.150" shouldWrap>
        <Stat
          label="Open promises"
          value={overview.open.valueText}
          hint={`${overview.open.promises} promises on ${overview.open.workItems} work items`}
        />
        <Stat
          label={`At risk within ${overview.atRiskSoon.days} days`}
          value={overview.atRiskSoon.valueText}
          hint={`${overview.atRiskSoon.promises} promise${overview.atRiskSoon.promises === 1 ? ' needs' : 's need'} attention`}
        />
        <Stat
          label="Kept against broken"
          value={`${kept.kept + kept.keptLate} / ${kept.broken}`}
          hint={`${kept.kept} kept, ${kept.keptLate} kept late, ${kept.broken} broken`}
        />
      </Inline>

      <Stack space="space.100">
        <Inline spread="space-between" alignBlock="center">
          <Heading size="small">Promises that need attention first</Heading>
          <LoadingButton appearance="subtle" isLoading={busy} onClick={() => void load()}>
            Recheck now
          </LoadingButton>
        </Inline>
        <DynamicTable head={PROMISE_HEAD} rows={PromiseRows({ promises: overview.promises })} rowsPerPage={10} />
      </Stack>

      <Stack space="space.100">
        <Heading size="small">Money riding on each work item</Heading>
        <DynamicTable
          head={{
            cells: [
              { key: 'work', content: 'Work item', width: 16 },
              { key: 'summary', content: 'What it is', width: 30 },
              { key: 'total', content: 'Open money', width: 14 },
              { key: 'risk', content: 'At risk', width: 12 },
              { key: 'forecast', content: 'Forecast', width: 28 },
            ],
          }}
          rows={overview.byWorkItem.map((row) => ({
            key: row.workItemKey,
            cells: [
              { key: `k-${row.workItemKey}`, content: <WorkItemLink workItemKey={row.workItemKey} /> },
              {
                key: `s-${row.workItemKey}`,
                content: (
                  <Stack space="space.025">
                    <Text>{row.summary}</Text>
                    <Text size="small" color="color.text.subtle">
                      {row.promises} promise{row.promises === 1 ? '' : 's'}
                    </Text>
                  </Stack>
                ),
              },
              { key: `t-${row.workItemKey}`, content: <Text weight="semibold">{row.totalText}</Text> },
              {
                key: `r-${row.workItemKey}`,
                content: row.atRiskText ? <Lozenge appearance="removed">{row.atRiskText}</Lozenge> : <Text>—</Text>,
              },
              {
                key: `f-${row.workItemKey}`,
                content: (
                  <Inline space="space.100" alignBlock="center" shouldWrap>
                    <Text>{row.forecastLabel}</Text>
                    <ConfidenceLozenge confidence={row.confidence} />
                  </Inline>
                ),
              },
            ],
          }))}
          rowsPerPage={10}
        />
      </Stack>

      {overview.closed.length > 0 ? (
        <Stack space="space.100">
          <Heading size="small">Promises that have closed</Heading>
          <DynamicTable head={PROMISE_HEAD} rows={PromiseRows({ promises: overview.closed })} rowsPerPage={10} />
          {kept.months.length > 0 ? (
            <Text size="small" color="color.text.subtle">
              {kept.months.map((m) => `${m.monthLabel}: ${m.kept} kept, ${m.keptLate} kept late, ${m.broken} broken`).join(' · ')}
            </Text>
          ) : null}
        </Stack>
      ) : null}

      {overview.lastCheckedIso ? (
        <Text size="small" color="color.text.subtlest">
          Last rechecked {whenRechecked(overview.lastCheckedIso)}. The app also rechecks every hour.
        </Text>
      ) : null}
    </Stack>
  );
};

const SlipResultModal = ({
  result,
  onClose,
}: {
  result: { moved: Array<{ key: string; summary: string; from: string; to: string }>; posted: Array<{ text: string }>; problems: string[] };
  onClose: () => void;
}): JSX.Element => (
  <Modal onClose={onClose} width="medium">
    <ModalHeader>
      <ModalTitle>Two work items slipped</ModalTitle>
    </ModalHeader>
    <ModalBody>
      <Stack space="space.200">
        <Problems problems={result.problems} />
        <Field label="Due dates changed in Jira">
          <Stack space="space.050">
            {result.moved.map((move) => (
              <Inline key={move.key} space="space.100" alignBlock="center" shouldWrap>
                <WorkItemLink workItemKey={move.key} />
                <Text size="small">
                  {move.summary}: {move.from} moved to {move.to}
                </Text>
              </Inline>
            ))}
          </Stack>
        </Field>
        <Field label={result.posted.length === 1 ? 'The one comment the owner was sent' : 'Comments the owner was sent'}>
          {result.posted.length === 0 ? (
            <Text size="small">No promise changed status, so no comment was posted.</Text>
          ) : (
            <Stack space="space.050">
              {result.posted.map((post, index) => (
                <Text key={index} size="small">
                  {post.text}
                </Text>
              ))}
            </Stack>
          )}
        </Field>
        <Text size="small" color="color.text.subtle">
          Open the Promises tab to see the money that moved, or the work item itself to read the comment.
        </Text>
      </Stack>
    </ModalBody>
    <ModalFooter>
      <Button appearance="primary" onClick={onClose}>
        Close
      </Button>
    </ModalFooter>
  </Modal>
);

const GetStartedTab = (): JSX.Element => {
  const [started, setStarted] = useState<StartedView>();
  const [failure, setFailure] = useState<string>();
  const [space, setSpace] = useState<string>();
  const [progress, setProgress] = useState<{ done: number; total: number; message: string } | undefined>();
  const [running, setRunning] = useState<'seed' | 'reset' | 'slip' | 'schema' | undefined>();
  const [notes, setNotes] = useState<string[]>([]);
  const [slip, setSlip] = useState<any>();

  const load = useCallback(async () => {
    setFailure(undefined);
    try {
      const next = (await invoke('getStarted')) as StartedView;
      setStarted(next);
      setSpace((current) => current ?? next.seed?.spaceKey ?? next.suggestedSpace);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const runSeed = async () => {
    if (!space) return;
    setRunning('seed');
    setFailure(undefined);
    setNotes([]);
    try {
      let step = (await invoke('startSeed', { spaceKey: space })) as any;
      setProgress({ done: step.done, total: step.total, message: step.message });
      for (let guard = 0; guard < 40 && !step.finished; guard += 1) {
        step = await invoke('seedStep');
        setProgress({ done: step.done, total: step.total, message: step.message });
      }
      setNotes(step.state?.notes ?? []);
      await load();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(undefined);
      setProgress(undefined);
    }
  };

  const runReset = async () => {
    setRunning('reset');
    setFailure(undefined);
    setNotes([]);
    try {
      let step = (await invoke('resetStep')) as any;
      setProgress({ done: step.done, total: step.total, message: step.message });
      for (let guard = 0; guard < 40 && !step.finished; guard += 1) {
        step = await invoke('resetStep');
        setProgress({ done: step.done, total: step.total, message: step.message });
      }
      setNotes(step.notes ?? []);
      await load();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(undefined);
      setProgress(undefined);
    }
  };

  const runSlip = async () => {
    setRunning('slip');
    setFailure(undefined);
    try {
      setSlip(await invoke('simulateSlip'));
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(undefined);
    }
  };

  const applySchema = async () => {
    setRunning('schema');
    setFailure(undefined);
    try {
      await invoke('applySchema');
      await load();
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRunning(undefined);
    }
  };

  if (!started && !failure) return <Spinner label="Checking the app's storage" />;

  const seed = started?.seed;
  const spaceOptions = (started?.spaces ?? []).map((s) => ({ label: `${s.name} (${s.key})`, value: s.key }));
  const seededKeys = Object.values(seed?.keys ?? {});

  return (
    <Stack space="space.300">
      {failure ? <Failure message={failure} /> : null}

      <Stack space="space.100">
        <Heading size="small">1. Storage</Heading>
        {started?.schema.ok ? (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Lozenge appearance="success" isBold>
              Schema applied
            </Lozenge>
            <Text size="small">
              {started.counts.promises} promises, {started.counts.customers} customers and {started.counts.forecasts} forecasts stored.
            </Text>
          </Inline>
        ) : (
          <Stack space="space.100">
            <SectionMessage appearance="error" title="The storage schema is not applied yet">
              <Text>{started?.schema.error ?? 'Forge SQL has not finished setting up this installation.'}</Text>
            </SectionMessage>
            <Box>
              <LoadingButton appearance="primary" isLoading={running === 'schema'} onClick={() => void applySchema()}>
                Apply the schema now
              </LoadingButton>
            </Box>
          </Stack>
        )}
      </Stack>

      <Stack space="space.100">
        <Heading size="small">2. Load the demo workspace</Heading>
        <Text>
          Promise Keeper creates four pieces of work with their child work items, four invented customers and ten
          promises, in one space you choose. Seven of the promises are still open and carry $1.1M between them; the
          other three have closed already, one kept, one kept late and one broken. Everything it creates can be
          removed again with Reset.
        </Text>
        {started?.spacesError ? <Problems problems={[started.spacesError]} /> : null}
        {seed ? (
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Lozenge appearance={seed.step === 'done' ? 'success' : 'inprogress'} isBold>
                {seed.step === 'done' ? 'Loaded' : 'Part way through'}
              </Lozenge>
              <Text size="small">
                {seed.created} work items in {seed.spaceKey}, created as {seed.parentTypeName} and {seed.childTypeName}
                {seed.priorityName ? ` at ${seed.priorityName} priority` : ''}.
              </Text>
            </Inline>
            {seededKeys.length > 0 ? (
              <Inline space="space.100" shouldWrap>
                {seededKeys.slice(0, 8).map((key) => (
                  <WorkItemLink key={key} workItemKey={key} />
                ))}
              </Inline>
            ) : null}
            {seed.flat ? (
              <SectionMessage appearance="information" title="This space has no epic-level work item type">
                <Text>Each promise is tracked on its own work item, and Simulate slip is not available here.</Text>
              </SectionMessage>
            ) : null}
          </Stack>
        ) : (
          <Stack space="space.100">
            <Label labelFor="space">Space to load it into</Label>
            <Select
              id="space"
              options={spaceOptions}
              value={spaceOptions.find((o) => o.value === space)}
              onChange={(option: any) => setSpace(option?.value)}
              placeholder="Choose a space"
            />
          </Stack>
        )}
        {progress ? (
          <Stack space="space.050">
            <ProgressBar value={progress.total ? progress.done / progress.total : 0} ariaLabel={progress.message} />
            <Text size="small">{progress.message}</Text>
          </Stack>
        ) : null}
        <Problems problems={notes} title="Worth knowing" />
        <ButtonGroup>
          <LoadingButton
            appearance="primary"
            isLoading={running === 'seed'}
            isDisabled={!space || Boolean(seed) || !started?.schema.ok}
            onClick={() => void runSeed()}
          >
            Load demo workspace
          </LoadingButton>
          <LoadingButton
            isLoading={running === 'slip'}
            isDisabled={!seed || seed.step !== 'done' || seed.flat}
            onClick={() => void runSlip()}
          >
            Simulate slip
          </LoadingButton>
          <LoadingButton appearance="subtle" isLoading={running === 'reset'} isDisabled={!seed} onClick={() => void runReset()}>
            Reset
          </LoadingButton>
        </ButtonGroup>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">3. Try it on your own work</Heading>
        <Text>
          Open any work item, expand the Promise Keeper panel on the right, and add a promise. The forecast reads the due
          dates on that work item and its children, and any release they are in. Nothing is sent to anyone: the app
          records promises, scores them against the work, and drafts an update for you to send.
        </Text>
      </Stack>

      <Stack space="space.100">
        <Heading size="small">4. Ask the Promise Clerk</Heading>
        <Text>
          Open Chat and pick Promise Clerk. Try "What did we promise Brightline Freight?" or "Which promises are at
          risk?". The agent only answers from the app's own actions, so every date and amount it gives you is in the app.
        </Text>
      </Stack>

      <ModalTransition>{slip ? <SlipResultModal result={slip} onClose={() => setSlip(undefined)} /> : null}</ModalTransition>
    </Stack>
  );
};

const Page = (): JSX.Element => {
  // `visit` changes every time the reader switches tab, which remounts the panel and makes it read
  // again. Without it, the Promises tab keeps whatever it read when the page first opened.
  const [visit, setVisit] = useState(0);
  return (
    <Stack space="space.200">
      <Text color="color.text.subtle">Every promise sales makes, tied to the work that keeps it.</Text>
      <Tabs id="promise-keeper-tabs" shouldUnmountTabPanelOnChange onChange={() => setVisit((n) => n + 1)}>
        <TabList>
          <Tab>Promises</Tab>
          <Tab>Get started</Tab>
        </TabList>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            <PromisesTab key={`promises-${visit}`} />
          </Box>
        </TabPanel>
        <TabPanel>
          <Box paddingBlockStart="space.200">
            <GetStartedTab key={`started-${visit}`} />
          </Box>
        </TabPanel>
      </Tabs>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Page />
  </React.StrictMode>,
);
