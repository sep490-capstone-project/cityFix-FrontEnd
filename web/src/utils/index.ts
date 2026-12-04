export * from './datetime';

import { formatVnDateTime } from './datetime';

export function formatDate(dateString: string): string {
  return formatVnDateTime(dateString, '');
}
