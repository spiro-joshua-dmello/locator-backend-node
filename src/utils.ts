import { t } from "elysia";

export const tQueryDefaultersList = t.Object({
  // TODO: Rewrite to enum (KE, RW, BJ, TG)
  country: t.String({
    minLength: 2,
    maxLength: 2,
    error: "invalid query parameter `country` in request",
  }),
});

export const tParamsDefaultersLocationFrequent = t.Object({
  vrn: t.String({
    error: "invalid vehicle number",
  }),
});

export const tParamsDefaultersLocationParking = t.Object({
  vrn: t.String({
    error: "invalid vehicle number",
  }),
});

export const tParamsDefaultersLocationLive = t.Object({
  vrn: t.String({
    error: "invalid vehicle number",
  }),
});

export const tParamsDefaultersMobilization = t.Object({
  id: t.Number({
    error: "invalid vehicle identifier format",
  }),
});

export function fieldsToProperties(fieldNames: string[], fieldValues: any[]) {
  if (!Array.isArray(fieldNames) || !Array.isArray(fieldValues)) {
    throw new TypeError("Both arguments must be arrays.");
  }

  const len = fieldNames.length;
  if (len !== fieldValues.length) {
    throw new Error("fieldNames and fieldValues must have the same length.");
  }

  const properties: Record<string, any> = {};
  for (let i = 0; i < len; i++) {
    properties[fieldNames[i]] = fieldValues[i];
  }

  return properties;
}