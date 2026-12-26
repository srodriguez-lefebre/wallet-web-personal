import { expect, test } from "vitest";

import { instantSchema } from "./instant.js";
import { recordCreateSchema } from "./records.js";

test.each(["2026-12-25T12:30Z", "2026-12-25T12:30:01Z", "2026-12-25T12:30:01.123Z"])(
  "reads current and initial exports at %s",
  (occurredAt) => {
    const item = {
      type: "expense",
      paymentType: "other",
      paymentStatus: "needs_review",
      amount: 10,
      currency: "UYU",
      occurredAt,
    };
    expect(recordCreateSchema.parse(item).occurredAt).toBe(occurredAt);
  },
);
test.each(["2026-02-31T12:30Z", "2026-12-25T12:30", "2026-12-25T12:30:61Z", "2026-12-25T12:3Z"])(
  "invalid instant %s",
  (value) => {
    expect(instantSchema.safeParse(value).success).toBe(false);
  },
);
