import type { LeaveItem } from './App';

const escapeIcsText = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');

const pad = (value: number) => String(value).padStart(2, '0');

const toIcsDate = (isoDate: string) => isoDate.replace(/-/g, '');

const nextDay = (isoDate: string) => {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(year, month - 1, day + 1);
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
};

export function downloadLeavesIcs(leaves: LeaveItem[], year: number) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CongésZen//Calendrier congés//FR',
    'CALSCALE:GREGORIAN',
  ];

  leaves
    .filter((leave) => leave.date.startsWith(`${year}-`) && leave.days > 0)
    .forEach((leave, index) => {
      const period = leave.halfDay
        ? leave.halfDay === 'morning'
          ? ['090000', '130000']
          : ['140000', '180000']
        : null;
      const date = toIcsDate(leave.date);
      const title = `${leave.type}${leave.halfDay ? ` - demi-journée (${leave.halfDay === 'morning' ? 'matin' : 'après-midi'})` : ''}${leave.label ? ` - ${leave.label}` : ''}`;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:congeszen-${year}-${leave.id}-${index}@congeszen`);
      lines.push(`DTSTAMP:${stamp}`);
      if (period) {
        lines.push(`DTSTART:${date}T${period[0]}`);
        lines.push(`DTEND:${date}T${period[1]}`);
      } else {
        lines.push(`DTSTART;VALUE=DATE:${date}`);
        lines.push(`DTEND;VALUE=DATE:${nextDay(leave.date)}`);
      }
      lines.push(`SUMMARY:${escapeIcsText(title)}`);
      if (leave.label) lines.push(`DESCRIPTION:${escapeIcsText(leave.label)}`);
      lines.push('END:VEVENT');
    });

  lines.push('END:VCALENDAR');
  downloadBlob(new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/calendar;charset=utf-8' }), `congeszen-${year}.ics`);
}

export function downloadLeavesCsv(leaves: LeaveItem[], year: number) {
  const rows = [
    ['Date', 'Type', 'Durée (jours)', 'Demi-journée', 'Libellé'],
    ...leaves
      .filter((leave) => leave.date.startsWith(`${year}-`))
      .map((leave) => [
        leave.date,
        leave.type,
        String(leave.days).replace('.', ','),
        leave.halfDay ? (leave.halfDay === 'morning' ? 'Matin' : 'Après-midi') : '',
        leave.label ?? '',
      ]),
  ];
  const csv = '\uFEFF' + rows.map((row) => row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(';')).join('\r\n');
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `congeszen-${year}.csv`);
}
