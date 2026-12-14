const demo = require('./demo');
const meta = require('./meta');
const metaPages = require('./meta-pages');
const ga4 = require('./ga4');
const googleAds = require('./google-ads');
const youtube = require('./youtube');
const salesforce = require('./salesforce');
const googleReviews = require('./google-reviews');

// Still to come, listed so the Sources screen shows the roadmap honestly.
const planned = [
  { kind: 'sfmc', name: 'Salesforce Marketing Cloud', status: 'planned', note: 'Email sends, opens and clicks (a separate API from Salesforce reports).' }
];

const ready = { demo, meta, 'meta-pages': metaPages, 'google-ads': googleAds, ga4, youtube, salesforce, 'google-reviews': googleReviews };
module.exports = { ready, planned, get: (k) => ready[k] };
