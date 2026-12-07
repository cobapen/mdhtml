/** DeepMerge | Yamavol | v0.3.0 | 2026-12-04 */
type Primitive = string | number | boolean | symbol | bigint | null | undefined;

export type DeepPartial<T> = 
  T extends Array<infer X>
    ? Array<DeepPartial<X>>
    : T extends Function
      ? T
      : T extends object
        ? { [K in keyof T]?: DeepPartial<T[K]> }
        : T;


type BuiltinObject =
  | Date
  | RegExp
  | Map<any, any>
  | Set<any>
  | WeakMap<any, any>
  | WeakSet<any>
  | Promise<any>
  | Error
  | ArrayBuffer
  | DataView
  | Int8Array
  | Uint8Array
  | Uint8ClampedArray
  | Int16Array
  | Uint16Array
  | Int32Array
  | Uint32Array
  | Float32Array
  | Float64Array
  | BigInt64Array
  | BigUint64Array;

type IsPlainObject<T> = T extends object
  ? T extends BuiltinObject
    ? false
    : T extends Function
      ? false
      : T extends readonly any[]
        ? false
        : true
  : false;

type RequiredKeys<T extends object> = {
  [K in keyof T]-?: {} extends Pick<T, K> ? never : K;
}[keyof T];

type DefinedKeys<T extends object> = {
  [K in RequiredKeys<T>]: undefined extends T[K] ? never : K;
}[RequiredKeys<T>];

type MergedValue<T extends object, U extends object, K, O extends MergeOptions> =
  K extends keyof U
    ? DeepMerged<K extends keyof T ? T[K] : undefined, U[K], O>
    : K extends keyof T
      ? T[K]
      : never;

type ReservedKey = "__proto__" | "constructor" | "prototype";

type DeepMergedObject<T extends object, U extends object, O extends MergeOptions> = {
  [K in Exclude<RequiredKeys<T> | DefinedKeys<U>, ReservedKey>]: MergedValue<T, U, K, O>;
} & {
  [K in Exclude<keyof T | keyof U, RequiredKeys<T> | DefinedKeys<U> | ReservedKey>]?: MergedValue<T, U, K, O>;
};

type Strategy<O, K extends PropertyKey, Default> = O extends unknown
  ? K extends keyof O
    ? Exclude<O[K], undefined> | (undefined extends O[K] ? Default : never)
    : Default
  : never;

type ArrayResult<T, U, Item, O extends MergeOptions, Mode> =
  Mode extends "atomic" ? U
    : T extends ReadonlyArray<infer TargetItem>
      ? Mode extends "replace" ? Array<DeepMerged<undefined, Item, O>>
        : Mode extends "deepmerge" ? Array<
          DeepMerged<undefined, TargetItem | Item, O> | DeepMerged<DeepMerged<undefined, TargetItem, O>, Item, O>
        >
          : Array<DeepMerged<undefined, TargetItem | Item, O>>
      : Array<DeepMerged<undefined, Item, O>>;

type MapResult<T, U, Key, Value, O extends MergeOptions, Mode> =
  Mode extends "atomic" ? U
    : T extends Map<infer TargetKey, infer TargetValue>
      ? Map<Key | TargetKey, TargetValue | DeepMerged<undefined, Exclude<Value, undefined>, O> |
        (Mode extends "deepmerge" ? DeepMerged<TargetValue, Exclude<Value, undefined>, O> : never)>
      : Map<Key, DeepMerged<undefined, Exclude<Value, undefined>, O>>;

type SetResult<T, U, Item, Mode> = Mode extends "atomic" ? U
  : T extends Set<infer TargetItem> ? Set<TargetItem | Item> : Set<Item>;

type DeepMerged<T, U, O extends MergeOptions> =
  U extends undefined
    ? T
    : U extends ReadonlyArray<infer Item>
      ? ArrayResult<T, U, Item, O, Strategy<O, "array", "replace">>
      : U extends Map<infer Key, infer Value>
        ? MapResult<T, U, Key, Value, O, Strategy<O, "map", "atomic">>
        : U extends Set<infer Item>
          ? SetResult<T, U, Item, Strategy<O, "set", "atomic">>
          : U extends object
            ? IsPlainObject<U> extends true
              ? T extends object
                ? IsPlainObject<T> extends true ? DeepMergedObject<T, U, O> : DeepMergedObject<{}, U, O>
                : DeepMergedObject<{}, U, O>
              : U
            : U;

type MergeResult<T, U, O extends MergeOptions> =
  U extends undefined ? DeepMerged<undefined, T, O> : DeepMerged<T, U, O>;


export function isPrimitive(value: unknown): value is Primitive {
  return (
    value === null
    || typeof value === "string"
    || typeof value === "number"
    || typeof value === "boolean"
    || typeof value === "symbol"
    || typeof value === "bigint"
    || typeof value === "undefined"
  );
}

export function isFunction(value: unknown): value is Function {
  return typeof value === "function";
}

export function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null; // typeof null is "object"
}

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isObject(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export type ArrayMergeStrategy =
  | "replace"   // Deep clone the array and replace the dest. (Default)
  | "concat"    // Concat two arrays
  | "merge"     // Two arrays are merged, by an index-wise replacement
  | "deepmerge" // Two arrays are merged, by an index-wise deep-merge
  | "atomic";   // Treat array as atomic (Replace by Reference)

export type MapMergeStrategy = 
  | "atomic"      // Treat map as atomic (Default)
  | "merge"       // Replace dest items with source items.
  | "deepmerge";  // DeepMerge each items

export type SetMergeStrategy =
  | "atomic"      // Treat set as atomic (Replace by Reference) (Default)
  | "merge";      // Merge two sets

export interface MergeOptions {
  /** Strategy when merging array into array. Defaults to "replace". */
  array?: ArrayMergeStrategy;

  /** Strategy when merging Map into Map. Defaults to "atomic". */
  map?: MapMergeStrategy;

  /** Strategy when merging Set into Set. Defaults to "atomic". */
  set?: SetMergeStrategy;
}

/**
 * merge, a deepmerge implementation.
 * 
 * - target immutable
 * - prototype aware
 * - circular ref aware
 * - merge Arrays, Maps, Sets
 * - ignore unenumerable properties
 * - ignore undefined
 * 
 * Built-in objects are atomic values and won't be cloned. 
 * 
 * @param target target type 
 * @param source source type
 * @param options merge options
 * @returns merged object (target + source)
 */
export function merge<T>(target: T): DeepMerged<undefined, T, {}>;
export function merge<T, U>(target: T, source: U, options?: undefined): MergeResult<T, U, {}>;
export function merge<T, U, O extends MergeOptions | undefined>(target: T, source: U, options: O):
O extends MergeOptions ? MergeResult<T, U, O> : MergeResult<T, U, {}>;
export function merge(target: unknown, source?: unknown, options?: MergeOptions): unknown {
  const seen = new WeakMap<object, any>();
  const arrayStrategy: ArrayMergeStrategy = options?.array ?? "replace";
  const mapStrategy: MapMergeStrategy = options?.map ?? "atomic";
  const setStrategy: SetMergeStrategy = options?.set ?? "atomic";

  function _merge(target: any, source: any): any {
    if (!isObject(source)) { // primive or function
      return source;
    }
    else if (seen.has(source)) {
      return seen.get(source);
    }
    else {
      try {
        return _mergeobject(target, source);
      } finally {
        seen.delete(source);
      }
    }
  }

  function _mergeobject(target: any, source: object): any {
    if (Array.isArray(source)) {
      const srcArray = source as any[];
      const dstArray = Array.isArray(target) ? target as any[] : [];

      switch (arrayStrategy) {
        case "atomic": {
          return source;
        }
        // ----------------------------------------
        // Concat two arrays
        // 
        case "concat": {
          const result: any[] = [];
          seen.set(source, result);
          for (const item of dstArray) {
            result.push(_merge(undefined, item));
          }
          for (const item of srcArray) {
            result.push(_merge(undefined, item));
          }
          return result;
        }
        // ----------------------------------------
        // Replace, index wise (No deep merge)
        // 
        case "merge": {
          const result: any[] = [];
          seen.set(source, result);
          for (const item of dstArray) {
            result.push(_merge(undefined, item));
          }
          for (let i = 0; i < srcArray.length; i++) {
            if (srcArray[i] !== undefined) {
              result[i] = _merge(undefined, srcArray[i]);
            }
          }
          return result;
        }
        // ----------------------------------------
        // Deep-Merge, index wise
        //
        case "deepmerge": {
          const result: any[] = [];
          seen.set(source, result);

          for (const item of dstArray) {
            result.push(_merge(undefined, item));
          }

          // Deep-merge per index
          for (let i = 0; i < srcArray.length; i++) {
            const merged = _merge(result[i], srcArray[i]);
            if (merged !== undefined) {
              result[i] = merged;
            }
          }
          return result;
        }
        // ----------------------------------------
        // Replace dst with src (cloned)
        // 
        case "replace":
        default: {
          const result: any[] = [];
          seen.set(source, result);
          for (const item of srcArray) {
            result.push(_merge(undefined, item));
          }
          return result;
        }
      }
    }
    else if (isPlainObject(source)) {
      const targetIsPlain = isPlainObject(target);
      const resultProto = targetIsPlain
        ? Object.getPrototypeOf(target)
        : Object.getPrototypeOf(source);

      const result = Object.create(resultProto);
      if (targetIsPlain) {
        for (const key of dataKeys(target)) {
          defineData(result, key, Reflect.get(target, key));
        }
      }

      seen.set(source, result);
  
      for (const key of dataKeys(source)) {
        const left = Object.hasOwn(result, key) ? result[key] : undefined;
        const right = Reflect.get(source, key);
        const merged = _merge(left, right);
        if (merged !== undefined) {
          defineData(result, key, merged);
        }
      }
      return result;
    }
    else if (source instanceof Map) {
      const srcMap = source as Map<any, any>;
      const dstMap = target instanceof Map ? target as Map<any, any> : undefined;

      switch (mapStrategy) {
        // ----------------------------------------
        // [Map] Merge by key-wise deep-merge
        // 
        case "deepmerge": {
          const result = new Map<any, any>();
          seen.set(source, result);

          if (dstMap) {
            for (const [key, value] of dstMap) {
              result.set(key, value);
            }
          }

          for (const [key, value] of srcMap) {
            if (value === undefined) {
              continue;
            }
            const merged = _merge(result.get(key), value);
            if (merged !== undefined) {
              result.set(key, merged);
            }
          }
          return result;
        }
        // ----------------------------------------
        // [Map] Merge by key-wise replacement
        // 
        case "merge": {
          const result = new Map<any, any>();
          seen.set(source, result);

          if (dstMap) {
            for (const [key, value] of dstMap) {
              result.set(key, value);
            }
          }

          for (const [key, value] of srcMap) {
            if (value === undefined) {
              continue;
            }
            const merged = _merge(undefined, value);
            if (merged !== undefined) {
              result.set(key, merged);
            }
          }
          return result;
        }
        // ----------------------------------------
        // [Map] Atomic, replacement by reference
        // 
        case "atomic":
        default: {
          return source;
        }
      }
    }
    else if (source instanceof Set) {
      const srcSet = source as Set<any>;
      const dstSet = target instanceof Set ? target as Set<any> : undefined;

      switch (setStrategy) {
        // ----------------------------------------
        // [Set] Merge two sets (union)
        // 
        case "merge": {
          const result = new Set<any>();
          seen.set(source, result);

          if (dstSet) {
            for (const item of dstSet) {
              result.add(item);
            }
          }

          for (const item of srcSet) {
            result.add(item === source ? result : item);
          }
          return result;
        }
        // ----------------------------------------
        // [Set] Atomic, Replacement by reference
        // 
        case "atomic":
        default: {
          return source;
        }
      }
    }
    else {
      // Treat non-plain object as atomic values.  (Date, RegExp, etc...)
      return source;
    }
  }

  let merged = _merge(target, source);

  if (merged === undefined) {
    merged = _merge(undefined, target);
  }

  return merged === undefined ? target : merged;
}


export interface CloneOptions {
  array?: boolean;
  map?: boolean;
  set?: boolean;
  buffer?: boolean;
}


/**
 * clone, a deepclone implementation.
 * 
 * - prototype aware
 * - circular ref aware
 * - ignore unenumerable properties
 * - ignore undefined
 * - clones built-in objects (Date, RegExp, Map, Set, ArrayBuffer, TypedArrays)
 * - treats primitives and unclonable objects (Promise, Error,...) as atomic
 * 
 * @param source source
 * @returns cloned object
*/
export function clone<T>(source: T, options?: CloneOptions): T {
  const seen = new WeakMap<object, any>();
  const cloneArray = options?.array ?? true;
  const cloneMap = options?.map ?? true;
  const cloneSet = options?.set ?? true;
  const cloneBuffer = options?.buffer ?? true;

  function _clone(source: unknown): unknown { 
    
    if (!isObject(source)) {
      return source;
    }
    else if (seen.has(source)) {
      return seen.get(source);
    }
    else if (Array.isArray(source) && cloneArray) {
      const result: any[] = [];
      seen.set(source, result);
      for (const item of source) {
        result.push(_clone(item));
      }
      return result;
    }
    else if (isPlainObject(source)) {
      const proto = Object.getPrototypeOf(source);
      const result = Object.create(proto);
      seen.set(source, result);
      for (const key of dataKeys(source)) {
        const cloned = _clone(Reflect.get(source, key));
        if (cloned !== undefined) {
          result[key] = cloned;
          defineData(result, key, cloned);
        }
      }
      return result;
    }
    else if (source instanceof Date) {
      const result = new Date(source.getTime());
      seen.set(source, result);
      return result;
    }
    else if (source instanceof RegExp) {
      const result = new RegExp(source.source, source.flags);
      seen.set(source, result);
      return result;
    }
    else if (source instanceof Map && cloneMap) {
      const result = new Map<any, any>();
      seen.set(source, result);
      for (const [key, value] of source) {
        // DeepMerge ignores undefined here. DeepClone will clone it.
        result.set(key, _clone(value));
      }
      return result;
    }
    else if (source instanceof Set && cloneSet) {
      const result = new Set<any>();
      seen.set(source, result);
      for (const item of source) {
        result.add(_clone(item));
      }
      return result;
    }
    else if (source instanceof ArrayBuffer && cloneBuffer) {
      const src = source as ArrayBuffer;
      const result = src.slice(0);
      seen.set(source, result);
      return result;
    }
    else if (ArrayBuffer.isView(source) && cloneBuffer) {
      if (source instanceof DataView) {
        const src = source as DataView;
        const sliced = src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength);
        const result = new DataView(sliced);
        seen.set(source, result);
        return result;
      }
      // TypedArray
      const ctor = (source as any).constructor as (new (arg: any) => any);
      const result = new ctor(source);
      seen.set(source, result);
      return result;
    }
    else {
      // Other objects (Promise, Error, etc...) are considered non-clonable.
      return source;
    }
  }

  return _clone(source) as T;
}

function dataKeys(input: object): (string | symbol)[] {
  return Reflect.ownKeys(input).filter(key => {
    // skip dangerous keys
    if (key === "__proto__" || key === "constructor" || key === "prototype")
      return false;
    else
      return Object.prototype.propertyIsEnumerable.call(input, key);
  });
}

function defineData(result: object, key: string|symbol, value: unknown): void {
  Object.defineProperty(result, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true
  });
}