import { FAQS } from './faqs.js';
import { GITHUB, ORIGIN, PAGES } from './site.js';

const software = {
  '@type': 'SoftwareApplication',
  name: 'Filby',
  url: `${ORIGIN}/`,
  description: PAGES[0].description,
  applicationCategory: 'BusinessApplication',
  operatingSystem: 'Any that runs Node.js',
  license: 'https://spdx.org/licenses/ISC.html',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'GBP' },
  sameAs: [GITHUB],
};

const questions = {
  '@type': 'FAQPage',
  mainEntity: FAQS.map(({ question, answer }) => ({
    '@type': 'Question',
    name: question,
    acceptedAnswer: { '@type': 'Answer', text: answer.replace(/<[^>]+>/g, '') },
  })),
};

export const HOME_DATA = JSON.stringify({ '@context': 'https://schema.org', '@graph': [software, questions] });
