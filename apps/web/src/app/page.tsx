import { pageMetadata } from '@/lib/site-metadata';

export const metadata = {
  ...pageMetadata('/'),
  verification: { other: { 'msvalidate.01': 'FEE5EE156EB5255CFE2B3888A2EEC77E' } },
};

export { default } from './PageClient';
