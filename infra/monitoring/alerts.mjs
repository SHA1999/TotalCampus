// The email alerts. `ask` gives one row for each thing that is wrong, and `over` or `under` is the limit.
// Each rule waits `for` this long, so that a restart or one bad minute sends nothing.
export const alerts = [
  {
    uid: 'campus-site-down',
    title: 'CampusWeave does not answer',
    ask: 'min by (server, part) (probe_success)',
    under: 1,
    for: '3m',
    text: 'The {{ $labels.part }} on {{ $labels.server }} has not answered for 3 minutes.',
  },
  {
    uid: 'campus-server-gone',
    title: 'A server went silent',
    // It reported in the last half hour and does not now. A server that stays off sends no second email.
    ask: 'group by (server) (last_over_time(node_time_seconds[30m])) unless on (server) group by (server) (last_over_time(node_time_seconds[4m]))',
    over: 0,
    for: '3m',
    // The test server switches itself off at 20:00 and again at 23:30.
    quietAtNight: true,
    text: '{{ $labels.server }} has sent nothing for some minutes. It may be off, or its internet connection failed.',
  },
  {
    uid: 'campus-errors',
    title: 'Many requests fail',
    ask: 'sum by (server) (increase(campus_requests_total{outcome="failed"}[10m]))',
    over: 10,
    for: '2m',
    text: 'More than 10 requests failed in 10 minutes on {{ $labels.server }}. The dashboard Servers lists the errors.',
  },
  {
    uid: 'campus-messages',
    title: 'Messages to families are stuck',
    // 1,000 emails through one Gmail account take 20 minutes, so waiting half an hour can be normal.
    ask: 'max by (school) (campus_messages_oldest_seconds)',
    over: 2700,
    for: '5m',
    text: 'The oldest message of {{ $labels.school }} has waited more than 45 minutes.',
  },
  {
    uid: 'campus-worker',
    title: 'The background worker has stopped working',
    ask: 'max by (server, loop) (time() - campus_worker_round_timestamp_seconds)',
    over: 1800,
    for: '5m',
    text: 'The worker on {{ $labels.server }} has not finished a round of {{ $labels.loop }} for 30 minutes.',
  },
  {
    uid: 'campus-disk',
    title: 'The disk is nearly full',
    ask: '100 * min by (server) (node_filesystem_avail_bytes{mountpoint="/"} / node_filesystem_size_bytes{mountpoint="/"})',
    under: 10,
    for: '10m',
    text: 'Less than 10% of the disk of {{ $labels.server }} is free.',
  },
  {
    uid: 'campus-sign-ins',
    title: 'Many failed sign-ins',
    logs: true,
    ask: 'sum by (school) (count_over_time({source=~"app|containers"} |= `"event":"Sign-in failed"` | json [10m]))',
    over: 20,
    for: '0s',
    text: 'More than 20 sign-ins failed in 10 minutes {{ if $labels.school }}at {{ $labels.school }}{{ else }}without a school code{{ end }}. Someone may be guessing passwords.',
  },
]
