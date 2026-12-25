/** Seul endroit où l'app lit l'heure et le fuseau du Mac. */
import { jourLocal } from "@train-it/domaine";
import type { Moment } from "@train-it/donnees";

export const fuseauActuel = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export const jourActuel = () => jourLocal(new Date(), fuseauActuel());
export const moment = (): Moment => ({ jour: jourActuel(), maintenant: Date.now(), fuseau: fuseauActuel() });
