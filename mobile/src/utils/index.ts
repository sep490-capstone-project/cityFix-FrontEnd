import { formatVietnamDate } from '../api';

export function formatDate(dateString: string): string {
  return formatVietnamDate(dateString, true);
}
