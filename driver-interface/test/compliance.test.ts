import { registerCases } from '../src/node-test.js';
import { createStub } from './stub.js';

registerCases(createStub(), 'A stub that signs in with a password and shows nothing without a signed-in user');
registerCases(createStub({ anonymous: ['READ_CHANGES', 'READ_DRAFTS'] }), 'A stub that shows changes and drafts without a signed-in user');
registerCases(createStub({ anonymous: ['READ_CHANGES'] }), 'A stub that shows changes and not drafts without a signed-in user');
registerCases(createStub({ hints: false }), 'A stub that gives no hints');
registerCases(createStub({ signIn: 'device' }), 'A stub that signs in with a device code');
registerCases(createStub({ signIn: 'redirect' }), 'A stub that signs in with a redirect');
registerCases(createStub({ drafts: false }), 'A stub with no drafts');
registerCases(createStub({ releases: false }), 'A stub with no release actions');
