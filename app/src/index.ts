/**
 * Every function the manifest names. Each one is thin: it finds the right module and calls it.
 */
export { handler as panel } from './resolvers/panel';
export { handler as page } from './resolvers/page';
export { panelProperties, hourly } from './resolvers/triggers';
export { promisesForCustomerAction as actionPromisesForCustomer } from './resolvers/agent';
export { promiseRiskAction as actionPromiseRisk } from './resolvers/agent';
export { draftCustomerUpdateAction as actionDraftCustomerUpdate } from './resolvers/agent';
export { promisesOnWorkItemAction as actionPromisesOnWorkItem } from './resolvers/agent';
export { recordPromiseAction as actionRecordPromise } from './resolvers/capture';
export { findWorkItemsAction as actionFindWorkItems } from './resolvers/capture';
export { onWorkItemUpdated, recheckQueued } from './resolvers/events';
