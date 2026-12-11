export const activeRoles = ['mentor', 'admin'] as const;
export type ActiveRole = typeof activeRoles[number];