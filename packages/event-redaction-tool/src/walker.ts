import { FieldInfo, IMessageType, ScalarType } from "@protobuf-ts/runtime";

import { isReplaceable as defaultIsReplaceable } from "./allowlist.js";
import { applyRules, containsSearchedText, ReplacementRule } from "./rules.js";

type QualifiedProtobufField = `${string}.${string}`;

export type OccurrenceLocation = {
  qualifiedField: QualifiedProtobufField;
  path: string;
  replaced: boolean;
};

type RedactionResult = {
  occurrences: OccurrenceLocation[];
  anyValueReplaced: boolean;
};

type Context = {
  rules: readonly ReplacementRule[];
  isReplaceable: (typeName: string, fieldName: string) => boolean;
  occurrences: OccurrenceLocation[];
};

/* eslint-disable functional/immutable-data, @typescript-eslint/no-explicit-any */

export function redactMessageInPlace<T extends object>(
  type: IMessageType<T>,
  message: T,
  rules: readonly ReplacementRule[],
  isReplaceable: (
    typeName: string,
    fieldName: string
  ) => boolean = defaultIsReplaceable
): RedactionResult {
  const context: Context = { rules, isReplaceable, occurrences: [] };
  walkMessage(type, message, shortName(type.typeName), context);
  return {
    occurrences: context.occurrences,
    anyValueReplaced: context.occurrences.some(({ replaced }) => replaced),
  };
}

function shortName(typeName: string): string {
  return typeName.substring(typeName.lastIndexOf(".") + 1);
}

function walkMessage(
  type: IMessageType<any>,
  message: any,
  path: string,
  context: Context
): void {
  for (const field of type.fields) {
    const holder = field.oneof === undefined ? message : message[field.oneof];
    if (
      holder === undefined ||
      (field.oneof !== undefined && holder.oneofKind !== field.localName)
    ) {
      continue;
    }
    walkField(type, field, holder, `${path}.${field.name}`, context);
  }
}

function walkField(
  type: IMessageType<any>,
  field: FieldInfo,
  holder: any,
  path: string,
  context: Context
): void {
  const value = holder[field.localName];
  if (value === undefined || value === null) {
    return;
  }
  const qualifiedField: QualifiedProtobufField = `${type.typeName}.${field.name}`;
  const replaceable = context.isReplaceable(type.typeName, field.name);

  switch (field.kind) {
    case "scalar":
      if (field.T !== ScalarType.STRING) {
        return;
      }
      if (Array.isArray(value)) {
        value.forEach((item: string, index: number) => {
          value[index] = visitString(
            item,
            qualifiedField,
            `${path}[${index}]`,
            replaceable,
            context
          );
        });
      } else {
        holder[field.localName] = visitString(
          value,
          qualifiedField,
          path,
          replaceable,
          context
        );
      }
      return;
    case "message": {
      const messageType = field.T();
      if (Array.isArray(value)) {
        value.forEach((item: unknown, index: number) =>
          walkMessage(messageType, item, `${path}[${index}]`, context)
        );
      } else {
        walkMessage(messageType, value, path, context);
      }
      return;
    }
    case "map":
      for (const key of Object.keys(value)) {
        if (field.K === ScalarType.STRING) {
          reportMapKeyLeftUnchanged(key, qualifiedField, path, context);
        }
        const entryPath = `${path}<entry>`;
        if (field.V.kind === "scalar" && field.V.T === ScalarType.STRING) {
          value[key] = visitString(
            value[key],
            qualifiedField,
            entryPath,
            replaceable,
            context
          );
        } else if (field.V.kind === "message") {
          walkMessage(field.V.T(), value[key], entryPath, context);
        }
      }
      return;
    case "enum":
      return;
  }
}

function reportMapKeyLeftUnchanged(
  key: string,
  qualifiedField: QualifiedProtobufField,
  path: string,
  context: Context
): void {
  if (containsSearchedText(key, context.rules)) {
    context.occurrences.push({
      qualifiedField: `${qualifiedField}<key>`,
      path: `${path}<key>`,
      replaced: false,
    });
  }
}

function visitString(
  value: string,
  qualifiedField: QualifiedProtobufField,
  path: string,
  replaceable: boolean,
  context: Context
): string {
  if (!containsSearchedText(value, context.rules)) {
    return value;
  }
  context.occurrences.push({ qualifiedField, path, replaced: replaceable });
  return replaceable ? applyRules(value, context.rules) : value;
}

/* eslint-enable functional/immutable-data, @typescript-eslint/no-explicit-any */

export function collectReachableMessageTypes(
  roots: ReadonlyArray<IMessageType<object>>
): Map<string, IMessageType<object>> {
  const collected = new Map<string, IMessageType<object>>();
  const visit = (type: IMessageType<object>): void => {
    if (collected.has(type.typeName)) {
      return;
    }
    collected.set(type.typeName, type);
    for (const field of type.fields) {
      if (field.kind === "message") {
        visit(field.T());
      } else if (field.kind === "map" && field.V.kind === "message") {
        visit(field.V.T());
      }
    }
  };
  roots.forEach(visit);
  return collected;
}
