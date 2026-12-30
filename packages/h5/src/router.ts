import { createRouter, createWebHashHistory } from 'vue-router';

const routes = [
  { path: '/', component: () => import('./views/Home.vue') },
  { path: '/visitor/entry', component: () => import('./views/Entry.vue') },
  { path: '/staff/entry', component: () => import('./views/StaffEntry.vue') },
  { path: '/visitor', component: () => import('./views/Visitor.vue') },
  { path: '/visitor/self-register', component: () => import('./views/SelfRegister.vue') },
  { path: '/visitor/invitation', component: () => import('./views/Invitation.vue') },
  { path: '/pass', component: () => import('./views/Pass.vue') },
  { path: '/guardian', component: () => import('./views/GuardianConfirm.vue') },
  { path: '/invite', component: () => import('./views/Invite.vue') },
  { path: '/manage/approvals', component: () => import('./views/Approvals.vue') },
  { path: '/verify', component: () => import('./views/Verify.vue') },
];

export default createRouter({ history: createWebHashHistory(), routes });
