export const environments = ['Clear', 'Dawn', 'Sunset', 'Night', 'Overcast', 'Rain', 'Fog'] as const;
export type Environment = typeof environments[number];
export const environmentNames: Record<Environment, string> = {
  Clear: 'Klarer Tag', Dawn: 'Morgendämmerung', Sunset: 'Sonnenuntergang', Night: 'Nacht', Overcast: 'Bewölkt', Rain: 'Regen', Fog: 'Nebel',
};
export const isEnvironment = (value: unknown): value is Environment => environments.some(environment => environment === value);
export const wetGrip = (environment?: Environment) => environment === 'Rain' ? 0.82 : 1;
export function shower(station: number, length: number, clock: number) {
  const phase = station * 2 * Math.PI / length;
  return 0.5 + 0.32 * Math.sin(phase * 4 - clock / 46) + 0.18 * Math.cos(phase * 7 + clock / 70);
}
export const formats = ['sprint', 'cup', 'training', 'showcase'] as const;
export type Format = typeof formats[number];
export const isFormat = (value: unknown): value is Format => formats.some(format => format === value);
export const stages = ['warmup', 'qualifying', 'race', 'training'] as const;
export type Stage = typeof stages[number];
export const isStage = (value: unknown): value is Stage => stages.some(stage => stage === value);
export const stageNames: Record<Stage, string> = { warmup: 'Aufwärmen', qualifying: 'Qualifying', race: 'Rennen', training: 'Training' };
export type Team = 0 | 1;
export const teams = ['none', 'coop', 'versus'] as const;
export type TeamMode = typeof teams[number];
export const isTeamMode = (value: unknown): value is TeamMode => teams.some(mode => mode === value);
export const teamNames = ['Cyan', 'Orange'];
