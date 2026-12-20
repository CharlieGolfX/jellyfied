import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '@/api/types';
import { sortSessions } from './sessions';

const s = (fields: Partial<SessionInfo>) => fields as SessionInfo;

describe('sortSessions', () => {
  it('keeps the same order whichever session reported last', () => {
    const cgx = s({ Id: '1', UserName: 'cgx', DeviceName: 'Firefox', LastActivityDate: '2026-12-21T00:00:01Z' });
    const adrian = s({ Id: '2', UserName: 'adrian', DeviceName: 'Firefox', LastActivityDate: '2026-12-21T00:00:02Z' });
    expect(sortSessions([cgx, adrian]).map((x) => x.Id)).toEqual(['2', '1']);
    expect(sortSessions([adrian, cgx]).map((x) => x.Id)).toEqual(['2', '1']);
  });

  it('breaks ties by device, client and id', () => {
    const a = s({ Id: 'b', UserName: 'cgx', DeviceName: 'Mac', Client: 'Web' });
    const b = s({ Id: 'a', UserName: 'cgx', DeviceName: 'Mac', Client: 'Web' });
    const c = s({ Id: 'c', UserName: 'cgx', DeviceName: 'iPhone', Client: 'Web' });
    expect(sortSessions([a, b, c]).map((x) => x.Id)).toEqual(['c', 'a', 'b']);
  });

  it('does not change the list it was given', () => {
    const list = [s({ Id: '2', UserName: 'b' }), s({ Id: '1', UserName: 'a' })];
    sortSessions(list);
    expect(list.map((x) => x.Id)).toEqual(['2', '1']);
  });
});
