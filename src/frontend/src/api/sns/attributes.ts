// A message attribute as SNS's publish form holds it: its name, data type and
// value. Plain values, so `just test-frontend` reads them under plain Node.

/** The data types a message attribute may have. */
export const attributeTypes = ["String", "Number", "String.Array", "Binary"] as const

export type AttributeType = (typeof attributeTypes)[number]

/** One message attribute, as a row of the form. */
export type AttributeRow = { name: string; type: AttributeType; value: string }
