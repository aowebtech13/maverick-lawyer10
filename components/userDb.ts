import type { UserCredentials } from '../types';

const USER_DB_KEY = 'mavericksai-users';

// Helper to get users from localStorage
export const getUsers = (): Promise<UserCredentials[]> => {
  return new Promise((resolve) => {
    try {
      const users = window.localStorage.getItem(USER_DB_KEY);
      resolve(users ? JSON.parse(users) : []);
    } catch (e) {
      console.error("Failed to read user database:", e);
      resolve([]);
    }
  });
};

// Helper to save users to localStorage
export const saveUsers = (users: UserCredentials[]): Promise<void> => {
  return new Promise((resolve) => {
    try {
      window.localStorage.setItem(USER_DB_KEY, JSON.stringify(users));
    } catch (e) {
      console.error("Failed to save user database:", e);
    }
    resolve();
  });
};
