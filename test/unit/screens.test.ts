import { describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/server/db/database';
import { UserService } from '../../src/server/services/users';
import { apiAllowed, canSee, cleanScreens } from '../../src/shared/screens';

describe('screen permissions', () => {
  const limited = { role: 'user', screens: ['reports', 'carriers'] };

  it('admins and users without a list see everything', () => {
    expect(canSee({ role: 'admin', screens: [] }, 'dashboard')).toBe(true);
    expect(canSee({ role: 'user', screens: null }, 'activity')).toBe(true);
    expect(canSee(limited, 'reports')).toBe(true);
    expect(canSee(limited, 'dashboard')).toBe(false);
    expect(canSee(null, 'reports')).toBe(false);
  });

  it('guards the API calls of hidden screens', () => {
    expect(apiAllowed(limited, 'GET', '/api/dashboard')).toBe(false);
    expect(apiAllowed(limited, 'GET', '/api/reports/runs?limit=5')).toBe(true);
    expect(apiAllowed(limited, 'POST', '/api/reports/run')).toBe(true); // shared by dashboard & reports
    expect(apiAllowed(limited, 'POST', '/api/carriers/preview')).toBe(false);
    expect(apiAllowed(limited, 'POST', '/api/carriers/extract')).toBe(true);
    expect(apiAllowed(limited, 'PUT', '/api/carriers/companies/3')).toBe(true);
    // lists used for names stay readable, changes are blocked
    expect(apiAllowed(limited, 'GET', '/api/branches')).toBe(true);
    expect(apiAllowed(limited, 'POST', '/api/branches')).toBe(false);
    expect(apiAllowed(limited, 'GET', '/api/branches/export.csv')).toBe(false);
    expect(apiAllowed(limited, 'GET', '/api/activity')).toBe(false);
    // calls that belong to no screen are left to their own checks
    expect(apiAllowed(limited, 'GET', '/api/auth/me')).toBe(true);
    expect(apiAllowed({ role: 'admin', screens: [] }, 'GET', '/api/activity')).toBe(true);
  });

  it('stores the screens of a user', () => {
    expect(cleanScreens(['reports', 'nope', 'reports'])).toEqual(['reports']);
    expect(cleanScreens(null)).toBeNull();
    const users = new UserService(openDatabase(':memory:'));
    const admin = users.setupFirstAdmin({ username: 'admin', password: 'Admin-pass-1' });
    const u = users.create({ username: 'viewer', password: 'Viewer-pass-1', screens: ['reports'] });
    expect(u.screens).toEqual(['reports']);
    expect(users.update(u.id, { screens: null }, admin.id).screens).toBeNull();
    expect(users.update(u.id, { screens: [] }, admin.id).screens).toEqual([]);
    expect(admin.screens).toBeNull();
  });
});
