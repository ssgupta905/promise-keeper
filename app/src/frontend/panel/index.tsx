/**
 * The work item panel. It answers one question: what did we promise customers that depends on this
 * work item, and will the work land in time?
 *
 * The app drafts and records. It never changes anyone's work and never contacts a customer.
 */
import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  ButtonGroup,
  DatePicker,
  ErrorMessage,
  Form,
  FormFooter,
  Heading,
  HelperMessage,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  Select,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  TextArea,
  Textfield,
  useForm,
  useProductContext,
} from '@forge/react';
import { invoke, rovo } from '@forge/bridge';
import {
  Card,
  ConfidenceLozenge,
  Failure,
  Field,
  Problems,
  ReasonLine,
  STRENGTHS,
  StatusLozenge,
  VALUE_TYPES,
  WorkItemKeys,
  WorkItemLink,
} from '../common';
import type { DraftView, PanelView, PromiseView } from '../../shared/view';

interface AddFormFields {
  wording: string;
  valueAmount: string;
  newCustomerName: string;
  evidenceUrl: string;
}

const NEW_CUSTOMER = '__new__';

const AddPromiseModal = ({
  panel,
  onClose,
  onSaved,
}: {
  panel: PanelView;
  onClose: () => void;
  onSaved: (next: PanelView) => void;
}): JSX.Element => {
  const { register, handleSubmit, getFieldId } = useForm<AddFormFields>({
    defaultValues: { wording: '', valueAmount: '', newCustomerName: '', evidenceUrl: '' },
  });
  const [customerId, setCustomerId] = useState<string>(panel.customers[0]?.id ?? NEW_CUSTOMER);
  const [promisedDate, setPromisedDate] = useState<string>('');
  const [valueType, setValueType] = useState<string>('NEW_DEAL');
  const [strength, setStrength] = useState<string>('COMMITMENT');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();

  const customerOptions = [
    ...panel.customers.map((c) => ({ label: c.name, value: c.id })),
    { label: 'A customer not listed yet', value: NEW_CUSTOMER },
  ];

  const onSubmit = async (fields: AddFormFields) => {
    setSaving(true);
    setFailure(undefined);
    try {
      const response = (await invoke('addPromise', {
        issueKey: panel.workItemKey,
        draft: {
          customerId: customerId === NEW_CUSTOMER ? '' : customerId,
          newCustomerName: customerId === NEW_CUSTOMER ? fields.newCustomerName : '',
          wording: fields.wording,
          promisedDate,
          valueAmount: fields.valueAmount,
          valueType,
          strength,
          evidenceUrl: fields.evidenceUrl,
        },
      })) as { ok: boolean; errors?: Record<string, string>; panel?: PanelView };
      if (response.ok && response.panel) {
        onSaved(response.panel);
        onClose();
        return;
      }
      setErrors(response.errors ?? {});
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} width="medium">
      <ModalHeader>
        <ModalTitle>Add a promise</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Form onSubmit={handleSubmit(onSubmit)}>
          <Stack space="space.150">
            {failure ? <Failure message={failure} /> : null}
            <Stack space="space.050">
              <Label labelFor="customer">Customer</Label>
              <Select
                id="customer"
                options={customerOptions}
                value={customerOptions.find((o) => o.value === customerId)}
                onChange={(option: any) => setCustomerId(option?.value ?? NEW_CUSTOMER)}
              />
              {errors.customerId ? <ErrorMessage>{errors.customerId}</ErrorMessage> : null}
            </Stack>
            {customerId === NEW_CUSTOMER ? (
              <Stack space="space.050">
                <Label labelFor={getFieldId('newCustomerName')}>Customer name</Label>
                <Textfield {...register('newCustomerName')} placeholder="Brightline Freight" />
              </Stack>
            ) : null}
            <Stack space="space.050">
              <Label labelFor={getFieldId('wording')}>What was promised</Label>
              <TextArea
                {...register('wording', { required: true })}
                placeholder="SAML single sign-on, enforced for every user, live before their renewal."
              />
              <HelperMessage>Write it in the words you used with the customer.</HelperMessage>
              {errors.wording ? <ErrorMessage>{errors.wording}</ErrorMessage> : null}
            </Stack>
            <Stack space="space.050">
              <Label labelFor="promised-date">Promised by</Label>
              <DatePicker id="promised-date" value={promisedDate} onChange={setPromisedDate} />
              {errors.promisedDate ? <ErrorMessage>{errors.promisedDate}</ErrorMessage> : null}
            </Stack>
            <Stack space="space.050">
              <Label labelFor={getFieldId('valueAmount')}>Amount (USD)</Label>
              <Textfield {...register('valueAmount')} placeholder="240000" />
              <HelperMessage>What this promise is worth. Leave it empty if there is no number yet.</HelperMessage>
              {errors.valueAmount ? <ErrorMessage>{errors.valueAmount}</ErrorMessage> : null}
            </Stack>
            <Stack space="space.050">
              <Label labelFor="value-type">Kind of money</Label>
              <Select
                id="value-type"
                options={VALUE_TYPES}
                value={VALUE_TYPES.find((o) => o.value === valueType)}
                onChange={(option: any) => setValueType(option?.value ?? 'NEW_DEAL')}
              />
            </Stack>
            <Stack space="space.050">
              <Label labelFor="strength">How firmly it was said</Label>
              <Select
                id="strength"
                options={STRENGTHS}
                value={STRENGTHS.find((o) => o.value === strength)}
                onChange={(option: any) => setStrength(option?.value ?? 'COMMITMENT')}
              />
              <HelperMessage>A commitment counts for more than an intent when promises are sorted.</HelperMessage>
            </Stack>
            <Stack space="space.050">
              <Label labelFor={getFieldId('evidenceUrl')}>Where it was said (optional)</Label>
              <Textfield {...register('evidenceUrl')} placeholder="https://..." />
              {errors.evidenceUrl ? <ErrorMessage>{errors.evidenceUrl}</ErrorMessage> : null}
            </Stack>
            <FormFooter>
              <ButtonGroup>
                <Button appearance="subtle" onClick={onClose}>
                  Cancel
                </Button>
                <LoadingButton type="submit" appearance="primary" isLoading={saving}>
                  Add promise
                </LoadingButton>
              </ButtonGroup>
            </FormFooter>
          </Stack>
        </Form>
      </ModalBody>
    </Modal>
  );
};

const NewDateModal = ({
  promise,
  onClose,
  onSaved,
}: {
  promise: PromiseView;
  onClose: () => void;
  onSaved: (next: PanelView) => void;
}): JSX.Element => {
  const [newDate, setNewDate] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string>();

  const save = async () => {
    setSaving(true);
    setFailure(undefined);
    try {
      const response = (await invoke('recordNewDate', { promiseId: promise.id, newDate })) as {
        ok: boolean;
        error?: string;
        panel?: PanelView;
      };
      if (response.ok && response.panel) {
        onSaved(response.panel);
        onClose();
        return;
      }
      setFailure(response.error ?? 'The new date could not be recorded.');
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal onClose={onClose} width="small">
      <ModalHeader>
        <ModalTitle>Record a new date</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          {failure ? <Failure message={failure} /> : null}
          <Text>
            {promise.customerName} was promised {promise.promisedDateLabel}. Record the date you have now agreed with them.
            The old date is kept, so the history still shows what was first promised.
          </Text>
          <Stack space="space.050">
            <Label labelFor="new-date">New date</Label>
            <DatePicker id="new-date" value={newDate} onChange={setNewDate} />
          </Stack>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <ButtonGroup>
          <Button appearance="subtle" onClick={onClose}>
            Cancel
          </Button>
          <LoadingButton appearance="primary" isLoading={saving} onClick={save}>
            Record this date
          </LoadingButton>
        </ButtonGroup>
      </ModalFooter>
    </Modal>
  );
};

const DraftModal = ({ promise, onClose }: { promise: PromiseView; onClose: () => void }): JSX.Element => {
  const [draft, setDraft] = useState<DraftView>();
  const [failure, setFailure] = useState<string>();

  useEffect(() => {
    invoke('draftCustomerUpdate', { promiseId: promise.id })
      .then((result) => setDraft(result as DraftView))
      .catch((error: unknown) => setFailure(error instanceof Error ? error.message : String(error)));
  }, [promise.id]);

  return (
    <Modal onClose={onClose} width="large">
      <ModalHeader>
        <ModalTitle>Draft an update for {promise.customerName}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        {failure ? <Failure message={failure} /> : null}
        {!draft && !failure ? <Spinner label="Reading the work behind this promise" /> : null}
        {draft ? (
          <Stack space="space.200">
            <SectionMessage appearance="information" title="This is a draft">
              <Text>
                Promise Keeper never writes to a customer. Copy this, edit it in your own words, and send it yourself.
                Ask the Promise Clerk agent for a version in your own voice.
              </Text>
            </SectionMessage>
            <Field label="Subject">
              <Text weight="semibold">{draft.subject}</Text>
            </Field>
            <Field label="Draft: select it, copy it, and send it in your own words">
              <TextArea value={draft.body} isReadOnly resize="vertical" minimumRows={10} />
            </Field>
            <Field label="The facts behind it">
              <Stack space="space.100">
                {draft.facts.map((fact, index) => (
                  <ReasonLine key={index} reason={fact} />
                ))}
              </Stack>
            </Field>
            <Field label="What you could offer">
              <Stack space="space.050">
                {draft.options.map((option, index) => (
                  <Text key={index} size="small">
                    {option}
                  </Text>
                ))}
              </Stack>
            </Field>
          </Stack>
        ) : null}
      </ModalBody>
      <ModalFooter>
        <Button appearance="primary" onClick={onClose}>
          Close
        </Button>
      </ModalFooter>
    </Modal>
  );
};

const PromiseCard = ({
  promise,
  onDraft,
  onNewDate,
  onRemoved,
  workItemKey,
}: {
  promise: PromiseView;
  workItemKey: string;
  onDraft: (promise: PromiseView) => void;
  onNewDate: (promise: PromiseView) => void;
  onRemoved: (next: PanelView) => void;
}): JSX.Element => {
  const [removing, setRemoving] = useState(false);
  const [failure, setFailure] = useState<string>();

  const remove = async () => {
    setRemoving(true);
    setFailure(undefined);
    try {
      const response = (await invoke('removePromise', { promiseId: promise.id, issueKey: workItemKey })) as {
        ok: boolean;
        error?: string;
        panel?: PanelView;
      };
      if (response.ok && response.panel) onRemoved(response.panel);
      else setFailure(response.error ?? 'That promise could not be removed.');
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <Card>
      <Stack space="space.100">
        {failure ? <Failure message={failure} /> : null}
        <Inline space="space.100" alignBlock="center" shouldWrap>
          <Text weight="semibold">{promise.customerName}</Text>
          <StatusLozenge promise={promise} />
          {promise.simulated ? <Lozenge appearance="new">Simulated</Lozenge> : null}
        </Inline>
        <Text size="small">{promise.wording}</Text>
        <Inline space="space.150" shouldWrap>
          <Text size="small">
            {promise.valueText}
            {promise.strength === 'Commitment' ? '' : ` · ${promise.strength}`}
          </Text>
          <Text size="small">
            Promised {promise.promisedDateLabel}
            {promise.renegotiatedFromLabel ? ` (was ${promise.renegotiatedFromLabel})` : ''}
          </Text>
        </Inline>
        {promise.reasons.length > 0 ? (
          <Stack space="space.050">
            {promise.reasons.map((reason, index) => (
              <Text key={index} size="small" color="color.text.subtle">
                {reason}
              </Text>
            ))}
          </Stack>
        ) : null}
        <Inline space="space.100" shouldWrap>
          <Button spacing="compact" onClick={() => onDraft(promise)}>
            Draft customer update
          </Button>
          <Button spacing="compact" appearance="subtle" onClick={() => onNewDate(promise)}>
            Record a new date
          </Button>
          <LoadingButton spacing="compact" appearance="subtle" isLoading={removing} onClick={remove}>
            Remove this promise
          </LoadingButton>
        </Inline>
      </Stack>
    </Card>
  );
};

const ForecastBlock = ({ panel }: { panel: PanelView }): JSX.Element | null => {
  const forecast = panel.forecast;
  if (!forecast) return null;
  return (
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Heading size="xsmall">
          {forecast.delivered
            ? `Delivered ${forecast.deliveredAtLabel ?? ''}`.trim()
            : forecast.dateLabel
              ? `Forecast ${forecast.dateLabel}`
              : 'No date yet'}
        </Heading>
        <ConfidenceLozenge confidence={forecast.confidence} />
      </Inline>
      <Text size="small" color="color.text.subtle">
        {forecast.confidenceLabel}
        {forecast.openWorkItems > 0 ? ` · ${forecast.openWorkItems} open work item${forecast.openWorkItems === 1 ? '' : 's'}` : ''}
      </Text>
      <Stack space="space.100">
        {forecast.reasons.map((reason, index) => (
          <ReasonLine key={index} reason={reason} />
        ))}
        {forecast.slipSignals.map((signal, index) => (
          <ReasonLine key={`slip-${index}`} reason={signal} />
        ))}
      </Stack>
    </Stack>
  );
};

/**
 * Opens the Rovo chat sidebar on Promise Clerk, with the work item already named, so the account
 * owner can paste the email or call note instead of filling in the form. The agent reads out who was
 * promised what, by when and how firmly, shows it back, and records it once the person confirms.
 *
 * The open call did not settle while the chat stayed open when this was tried on 20 Dec, so nothing
 * is chained after it: the button fires and forgets, and only a failure is reported.
 */
const CaptureFromMessage = ({ workItemKey, summary }: { workItemKey: string; summary: string }): JSX.Element => {
  const [problem, setProblem] = useState<string>();
  const open = (): void => {
    setProblem(undefined);
    void rovo
      .open({
        type: 'forge',
        agentName: 'Promise Clerk',
        agentKey: 'promise-clerk',
        prompt:
          `I want to record a promise we made to a customer. The work item that delivers it is ` +
          `${workItemKey} (${summary}). Here is the email or call note it came from — read it, show me ` +
          `what you would record, and record it once I confirm:\n\n`,
      })
      .catch((error: unknown) => {
        setProblem(`Rovo chat could not be opened: ${error instanceof Error ? error.message : String(error)}`);
      });
  };
  return (
    <Stack space="space.050">
      <Button appearance="default" onClick={open}>
        Capture from an email or call note
      </Button>
      {problem ? <Problems problems={[problem]} title="Rovo chat did not open" /> : null}
    </Stack>
  );
};

const Panel = (): JSX.Element => {
  const context = useProductContext();
  const workItemKey = context?.extension?.issue?.key as string | undefined;
  const [panel, setPanel] = useState<PanelView>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [drafting, setDrafting] = useState<PromiseView>();
  const [newDateFor, setNewDateFor] = useState<PromiseView>();
  // Undefined until we know; the capture button only appears once Rovo says yes, so a site without
  // Rovo never sees a button that cannot work.
  const [rovoReady, setRovoReady] = useState<boolean>();

  const load = useCallback(async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      setPanel((await invoke('getPanel', { issueKey: workItemKey })) as PanelView);
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }, [workItemKey]);

  useEffect(() => {
    if (workItemKey) void load();
  }, [workItemKey, load]);

  useEffect(() => {
    rovo
      .isEnabled()
      .then(setRovoReady)
      .catch(() => setRovoReady(false));
  }, []);

  if (!workItemKey) return <Spinner label="Opening Promise Keeper" />;
  if (failure) {
    return (
      <Stack space="space.100">
        <Failure message={failure} hint="Try Recheck now. If it keeps failing, open the Promise Keeper page and check Get started." />
        <Button onClick={() => void load()}>Recheck now</Button>
      </Stack>
    );
  }
  if (!panel) return <Spinner label="Reading the work behind this promise" />;

  return (
    <Stack space="space.200">
      <Problems problems={panel.problems} />
      {panel.posted.length > 0 ? (
        <SectionMessage appearance="warning" title="The owner has been told">
          <Stack space="space.050">
            {panel.posted.map((post) => (
              <Text key={post.promiseId} size="small">
                {post.text}
              </Text>
            ))}
          </Stack>
        </SectionMessage>
      ) : null}

      {panel.promises.length === 0 ? (
        <Stack space="space.100">
          <Text>
            No promise is recorded against <WorkItemLink workItemKey={workItemKey} /> yet.
          </Text>
          <Text size="small" color="color.text.subtle">
            Add the promise a salesperson made that this work item keeps, and Promise Keeper will watch the dates for you.
          </Text>
          <Inline space="space.100" shouldWrap alignBlock="start">
            <Button appearance="primary" onClick={() => setAdding(true)}>
              Add promise
            </Button>
            {rovoReady ? (
              <CaptureFromMessage workItemKey={workItemKey} summary={panel.forecast?.summary ?? workItemKey} />
            ) : null}
          </Inline>
        </Stack>
      ) : (
        <Stack space="space.200">
          <ForecastBlock panel={panel} />
          <Stack space="space.100">
            {panel.promises.map((promise) => (
              <PromiseCard
                key={promise.id}
                promise={promise}
                workItemKey={workItemKey}
                onDraft={setDrafting}
                onNewDate={setNewDateFor}
                onRemoved={setPanel}
              />
            ))}
          </Stack>
          <Inline space="space.100" shouldWrap alignBlock="start">
            <Button appearance="primary" onClick={() => setAdding(true)}>
              Add promise
            </Button>
            {rovoReady ? (
              <CaptureFromMessage workItemKey={workItemKey} summary={panel.forecast?.summary ?? workItemKey} />
            ) : null}
            <LoadingButton appearance="subtle" isLoading={busy} onClick={() => void load()}>
              Recheck now
            </LoadingButton>
          </Inline>
        </Stack>
      )}

      <ModalTransition>
        {adding ? <AddPromiseModal panel={panel} onClose={() => setAdding(false)} onSaved={setPanel} /> : null}
      </ModalTransition>
      <ModalTransition>
        {drafting ? <DraftModal promise={drafting} onClose={() => setDrafting(undefined)} /> : null}
      </ModalTransition>
      <ModalTransition>
        {newDateFor ? (
          <NewDateModal promise={newDateFor} onClose={() => setNewDateFor(undefined)} onSaved={setPanel} />
        ) : null}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <Panel />
  </React.StrictMode>,
);
