import { createContext, useContext } from 'react';
export const LeRoute = createContext(null);
export function useLeRoute() {
  const value = useContext(LeRoute);
  if (!value) throw new Error('LifeEducation route context missing');
  return value;
}
