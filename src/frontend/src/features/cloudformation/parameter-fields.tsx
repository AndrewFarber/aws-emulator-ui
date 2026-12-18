import type { CfnTemplateParameter, StackParameter } from "@/api/cloudformation/client"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"

/** Each parameter's value, by key, as typed so far. */
export type ParameterValues = Record<string, string>

/** Each parameter's starting value: the one given, else the template's default. */
export function initialValues(
  parameters: CfnTemplateParameter[],
  current: StackParameter[] = [],
): ParameterValues {
  const values: ParameterValues = {}
  for (const p of parameters) {
    const given = current.find((c) => c.key === p.key)
    values[p.key] = given?.value ?? p.defaultValue ?? ""
  }
  return values
}

/** The typed values as CloudFormation parameters, one per declared parameter. */
export function parameterList(
  parameters: CfnTemplateParameter[],
  values: ParameterValues,
): StackParameter[] {
  return parameters.map((p) => ({ key: p.key, value: values[p.key] ?? "" }))
}

/** One input per parameter a template declares; NoEcho ones are hidden as typed. */
export function ParameterFields({
  idPrefix,
  parameters,
  values,
  onChange,
}: {
  /** Makes each input's id unique on the page. */
  idPrefix: string
  parameters: CfnTemplateParameter[]
  values: ParameterValues
  onChange: (values: ParameterValues) => void
}) {
  return parameters.map((p) => (
    <Field key={p.key}>
      <FieldLabel htmlFor={`${idPrefix}-${p.key}`}>{p.key}</FieldLabel>
      <Input
        id={`${idPrefix}-${p.key}`}
        type={p.noEcho ? "password" : "text"}
        autoComplete="off"
        spellCheck={false}
        value={values[p.key] ?? ""}
        onValueChange={(value) => onChange({ ...values, [p.key]: value })}
      />
      {p.description && <FieldDescription>{p.description}</FieldDescription>}
    </Field>
  ))
}
