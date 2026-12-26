import { Access, SignInMethod } from '../src/index.js';
import { registerCases } from '../src/node-test.js';
import { createStub } from './stub.js';

registerCases(createStub(), 'A stub that signs in with a password and shows nothing without a signed-in user');
registerCases(createStub({ anonymous: [Access.READ_CHANGES, Access.READ_DRAFTS] }), 'A stub that shows changes and drafts without a signed-in user');
registerCases(createStub({ anonymous: [Access.READ_CHANGES] }), 'A stub that shows changes and not drafts without a signed-in user');
registerCases(createStub({ hints: false }), 'A stub that gives no hints');
registerCases(createStub({ signIn: SignInMethod.DEVICE }), 'A stub that signs in with a device code');
registerCases(createStub({ signIn: SignInMethod.REDIRECT }), 'A stub that signs in with a redirect');
registerCases(createStub({ drafts: false }), 'A stub with no drafts');
registerCases(createStub({ releases: false }), 'A stub with no release actions');
registerCases(createStub({ packageVersions: false }), 'A stub that reads no package versions');
