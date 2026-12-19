import { createElement, Plus, Trash2 } from "lucide"
import type { Field, FilterNode } from "./api"
import { OPERATOR_LABELS, defaultValueFor, operatorsFor } from "./query"

function ConditionRow(props: {
  node: FilterNode
  fields: Field[]
  onChange: (node: FilterNode) => void
  onRemove: () => void
}) {
  const field = () => props.fields.find(f => f.id === props.node.fieldId) ?? props.fields.find(f => !f.disabled)
  const update = (patch: Partial<FilterNode>) => props.onChange({ ...props.node, ...patch })

  function changeField(fieldId: string) {
    const next = props.fields.find(f => f.id === fieldId)
    if (!next) return
    const op = operatorsFor(next.type)[0]
    const node: FilterNode = { op, fieldId }
    if (op !== "isEmpty") node.value = defaultValueFor(next)
    props.onChange(node)
  }

  function changeOp(op: string) {
    const f = field()
    const node: FilterNode = { op, fieldId: props.node.fieldId }
    if (op !== "isEmpty") node.value = f ? defaultValueFor(f) : ""
    props.onChange(node)
  }

  function valueEditor() {
    const f = field()
    if (!f || props.node.op === "isEmpty") return null
    if (f.type === "Boolean") {
      return <select aria-label="条件值" value={String(props.node.value === true)}
        onChange={e => update({ value: e.currentTarget.value === "true" })}>
        <option value="true">是</option>
        <option value="false">否</option>
      </select>
    }
    if (f.type === "SingleSelect") {
      return <select aria-label="条件值" value={String(props.node.value ?? "")}
        onChange={e => update({ value: e.currentTarget.value })}>
        {f.choices.map(c => <option value={c.id}>{c.name}</option>)}
      </select>
    }
    if (f.type === "MultiSelect") {
      const selected = Array.isArray(props.node.value) ? props.node.value as string[] : []
      return <div class="multi-filter" aria-label="条件值">
        {f.choices.map(c => <label class="check">
          <input type="checkbox" checked={selected.includes(c.id)}
            onChange={e => {
              const next = e.currentTarget.checked
                ? [...new Set([...selected, c.id])]
                : selected.filter(id => id !== c.id)
              update({ value: next })
            }} />
          <span>{c.name}</span>
        </label>)}
      </div>
    }
    if (f.type === "Date") {
      return <input aria-label="条件值" type="date" value={String(props.node.value ?? "")}
        onInput={e => update({ value: e.currentTarget.value })} />
    }
    if (f.type === "Number") {
      return <input aria-label="条件值" type="text" inputmode="decimal" value={String(props.node.value ?? "")}
        onInput={e => {
          const raw = e.currentTarget.value
          const n = Number(raw)
          update({ value: raw.trim() !== "" && Number.isFinite(n) ? n : raw })
        }} />
    }
    return <input aria-label="条件值" type="text" value={String(props.node.value ?? "")}
      onInput={e => update({ value: e.currentTarget.value })} />
  }

  return <div class="condition-row" role="group" aria-label="筛选条件">
    <select aria-label="筛选字段" value={props.node.fieldId ?? ""}
      onChange={e => changeField(e.currentTarget.value)}>
      {props.fields.filter(f => !f.disabled).map(f => <option value={f.id}>{f.name}</option>)}
    </select>
    <select aria-label="筛选操作" value={props.node.op}
      onChange={e => changeOp(e.currentTarget.value)}>
      {operatorsFor(field()?.type ?? "Text").map(op =>
        <option value={op}>{OPERATOR_LABELS[op] ?? op}</option>)}
    </select>
    {valueEditor()}
    <button type="button" class="icon-btn" aria-label="移除条件" title="移除条件"
      onClick={() => props.onRemove()}>{createElement(Trash2)}</button>
  </div>
}

export function FilterEditor(props: {
  node: FilterNode
  fields: Field[]
  depth?: number
  root?: boolean
  onChange: (node: FilterNode) => void
  onRemove?: () => void
}) {
  const depth = () => props.depth ?? 0
  const children = () => props.node.children ?? []
  const addCondition = () => {
    props.onChange({ ...props.node, children: [...children(), defaultCondition()] })
  }
  const addGroup = () => {
    props.onChange({
      ...props.node,
      children: [...children(), { op: "and", children: [defaultCondition()] }]
    })
  }
  const defaultCondition = (): FilterNode => {
    const field = props.fields.find(f => !f.disabled) ?? props.fields[0]
    const op = field ? operatorsFor(field.type)[0] : "eq"
    const node: FilterNode = { op, fieldId: field?.id }
    if (field && op !== "isEmpty") node.value = defaultValueFor(field)
    return node
  }
  const updateChild = (index: number, next: FilterNode) => {
    const nextChildren = [...children()]
    nextChildren[index] = next
    props.onChange({ ...props.node, children: nextChildren })
  }
  const removeChild = (index: number) => {
    props.onChange({ ...props.node, children: children().filter((_, i) => i !== index) })
  }

  return <div class="filter-group" role="group" aria-label={props.root ? "筛选条件组" : "嵌套条件组"}>
    <div class="filter-group-head">
      <select aria-label="条件组合" value={props.node.op}
        onChange={e => props.onChange({ ...props.node, op: e.currentTarget.value })}>
        <option value="and">满足全部（AND）</option>
        <option value="or">满足任一（OR）</option>
      </select>
      {!props.root && <button type="button" class="icon-btn" aria-label="移除条件组"
        onClick={() => props.onRemove?.()}>{createElement(Trash2)}</button>}
    </div>
    {children().map((child, index) =>
      child.op === "and" || child.op === "or"
        ? <FilterEditor node={child} fields={props.fields} depth={depth() + 1}
            onChange={next => updateChild(index, next)} onRemove={() => removeChild(index)} />
        : <ConditionRow node={child} fields={props.fields}
            onChange={next => updateChild(index, next)} onRemove={() => removeChild(index)} />)}
    <div class="filter-actions">
      <button type="button" onClick={addCondition}>{createElement(Plus)}条件</button>
      {depth() < 2 && <button type="button" onClick={addGroup}>{createElement(Plus)}条件组</button>}
    </div>
  </div>
}
