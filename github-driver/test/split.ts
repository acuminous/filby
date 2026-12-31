import type { Case } from '@filby/driver-interface';
import { cases, SignInMethod } from '@filby/driver-interface';

const capabilities = { name: 'GitHub', signIn: SignInMethod.DEVICE, mergesOnApproval: false };

export const needsADriverThatCreatesDrafts = [
  'A driver that creates drafts gives nobody the access to create or update one without signing in',
  'A draft made in the UI takes the next number on the branch, and its migration is named after it',
  'The first migration on a branch is number 1',
  'A draft made in the UI as proposed is awaiting approval, as if its author had created it and then proposed it',
  'No draft is created or updated without a signed-in user',
  'A draft with no change set is not created',
  'A draft whose files would be written outside the migrations folder is not created',
  'A draft with a file that its migration does not name, or with two files of one name, is not created',
  'Two drafts made in the UI take the same number, and the second is behind once the first is merged',
  'Updating a draft that is behind gives it the next number and leaves the rest of it as it was',
  'A draft stays current while nothing that arrives adds a migration to its namespace',
  'A draft is only behind when the change set that arrived is for another entity, or takes effect after its own',
  'A draft is overtaken by a change set for one of its entities that takes effect on or before its own',
  'A draft is overtaken by an ALTER_ENTITY or a DROP_ENTITY for one of its entities, and only behind after one for another entity',
  'A draft is overtaken by a migration that cannot be read for what it touches',
  'Only a draft that is behind can be updated',
  'A draft that is behind or overtaken cannot be merged',
  'Migrations that are merged and not deployed are listed newest first, with what each touches',
  'A merged draft made in the UI is listed as not deployed, with what it touches',
  'Without a signed-in user, the driver lists undeployed migrations where its access says it reads changes and refuses otherwise',  'A draft of two migrations gives them consecutive numbers, in the order it was given them',
  'A merged draft of two migrations is one change that adds both, and each is listed as not deployed with what it touches',
  'Updating a draft of two migrations that is behind gives both the next numbers, and keeps their order',
  'A draft of two migrations is overtaken by a change set that counts against either of them',
  'A draft of two migrations is not created when either of them would be refused alone',
];

export const inapplicable = [
  'A user name and password sign a user in',
  'A wrong password is refused',
  'A redirect sign-in starts with a link to follow',
  'A driver that merges on approval answers an approval of a draft with the change',
  'A driver that merges on approval answers an approval of a release with the merged release',
  'A driver that merges on approval never has a draft waiting to be merged',
  'A driver that merges on approval never has a release waiting to be merged',
  ...needsADriverThatCreatesDrafts,
];

export const needsACodeThatNobodyEntered = ['A device sign-in starts with a code and a link, and waits'];

export const needsADraftBeforeAnyChange = [
  'A draft that is approved and merged becomes a change on the first server, and is available to the second',
  'An approved draft is not a change until it is merged',
  'A draft that has not been approved cannot be merged',
  'A change that came from an approved draft names no release on the first server',
];

export const needsAReleaseToAServerWithNothing = [
  'A proposed release carries the chosen change and every available change before it',
  'A release that is approved and merged puts its changes on the server',
  'An approved release is not on the server until it is merged',
  'A release that has not been approved cannot be merged',
  'Withdrawing an approved release closes it',
  'A change that a release carried names who proposed, approved and merged the release',
  'A change that a release carried keeps its author and the approver of its draft',
  'Withdrawing a proposed release closes it',
  'A release that is merged without a link to its changes is unlinked, and its changes stay available',
  'A later release that the driver merges carries the changes of an unlinked release, which is then linked',
];

export const needsTwoInstances = [
  'A session that one instance starts is honoured by another instance that shares its session store',
  'Signing out on one instance ends the session on another instance that shares its session store',
  'A device sign-in that one instance starts is continued by another instance that shares its session store',
  'Two instances that find access due for renewal at the same moment ask for one renewal, and both carry on',
];

export const awaitsTheNextRecording = [
  'An approved draft cannot be approved again',
  'A user who has approved a release cannot approve it again',
  'Releases are read a page at a time, by page number, each saying whether there are more',
  'Available changes are read a page at a time, by page number, each saying whether there are more',
  'A change that only edits a migration an earlier change added has the type OTHER, and adds no migration',
];

export const standIn = [...needsACodeThatNobodyEntered, ...needsADraftBeforeAnyChange, ...needsAReleaseToAServerWithNothing, ...needsTwoInstances, ...awaitsTheNextRecording];

export const recorded: { index: number; each: Case }[] = cases.flatMap((each, index) => (each.applies(capabilities) && !standIn.includes(each.name) ? [{ index, each }] : []));
