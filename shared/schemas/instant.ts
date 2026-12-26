import { z } from "zod";

// Older exports accepted UTC timestamps at minute precision. Keep both forms
// explicit in OpenAPI without relaxing calendar validation or local-time rules.
export const instantSchema = z.iso.datetime().or(z.iso.datetime({ precision: -1 }));
