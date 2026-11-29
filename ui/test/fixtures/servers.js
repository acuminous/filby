export default {
  servers: [
    { name: 'Production', url: process.env.PRODUCTION_URL, headers: { Authorization: `Bearer ${process.env.PRODUCTION_TOKEN}` } },
    { name: 'Staging', url: process.env.STAGING_URL, apiPath: '/reference', adminPath: '/manage' },
  ],
};
