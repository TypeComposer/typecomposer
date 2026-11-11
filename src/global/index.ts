import safariPolyfill from "./safari-polyfill";
safariPolyfill();
import { EventComponent, EventHandler } from "../core/event";
import { ElementType, computed, InputElement, ref, Ref, RefBoolean, refBoolean, RefList, RefMap, RefNumber, RefSet, RefString, refString, StyleProperties, InjectedType, SvgElement } from "../";

function deepCopy<T>(obj: T, cache = new WeakMap()): T {
  if (typeof ref === "function" && obj instanceof ref) obj = (obj as unknown as ref).valueOf() as T;
  if (obj === null || typeof obj !== "object") return obj;
  if (cache.has(obj)) return cache.get(obj);
  if (obj instanceof Node) return obj;
  if (typeof obj === "function") return obj;
  if (Object.getPrototypeOf(obj) === null) return obj;

  if (Array.isArray(obj)) {
    const arr = obj.map((item) => deepCopy(item, cache));
    cache.set(obj, arr);
    return arr as unknown as T;
  }
  if (obj instanceof Date) return new Date(obj) as unknown as T;
  if (obj instanceof RegExp) return new RegExp(obj) as unknown as T;
  if (obj instanceof Map) {
    const map = new Map();
    cache.set(obj, map);
    for (const [k, v] of obj) map.set(deepCopy(k, cache), deepCopy(v, cache));
    return map as unknown as T;
  }
  if (obj instanceof Set) {
    const set = new Set();
    cache.set(obj, set);
    for (const v of obj) set.add(deepCopy(v, cache));
    return set as unknown as T;
  }

  const clonedObj = Object.create(Object.getPrototypeOf(obj));
  cache.set(obj, clonedObj);
  for (const key of Reflect.ownKeys(obj)) {
    (clonedObj as any)[key] = deepCopy((obj as any)[key], cache);
  }
  if (Object.isFrozen(obj)) Object.freeze(clonedObj);
  else if (Object.isSealed(obj)) Object.seal(clonedObj);
  return clonedObj as T;
}
(globalThis as any).deepCopy = deepCopy;

const styleRef = Symbol("styleRef");
const parentComponentSymbol = Symbol("parentComponent");
const variantAll = Symbol("variantAll");
const variants = new Map<ComponentType, Map<string, (element?: IComponent) => void>>();
const mergeVariants = new Map<ComponentType, Map<string | typeof variantAll, ComponentType>>();

Object.defineProperty(Element.prototype, "extendedStyle", {
  get: function () {
    const el = this as Element;
    return {
      add(tag: string) {
        const tags = (el.getAttribute("tc-style") || "").split(/\s+/).filter(Boolean);
        if (!tags.includes(tag)) {
          tags.push(tag);
          el.setAttribute("tc-style", tags.join(" "));
        }
      },
      remove(tag: string) {
        const tags = (el.getAttribute("tc-style") || "").split(/\s+/).filter(Boolean);
        const i = tags.indexOf(tag);
        if (i !== -1) {
          tags.splice(i, 1);
          const newTags = tags.filter(Boolean).join(" ");
          if (!newTags.length) el.removeAttribute("tc-style");
          else el.setAttribute("tc-style", newTags);
        }
      },
      has(tag: string) {
        return (el.getAttribute("tc-style") || "").split(/\s+/).filter(Boolean).includes(tag);
      },
      toggle(tag: string) {
        this.has(tag) ? this.remove(tag) : this.add(tag);
      },
      replace(oldTag: string, newTag: string) {
        const tags = (el.getAttribute("tc-style") || "").split(/\s+/).filter(Boolean);
        const i = tags.indexOf(oldTag);
        if (i !== -1) {
          tags[i] = newTag;
          el.setAttribute("tc-style", tags.join(" "));
        }
        else {
          tags.push(newTag);
        }
        el.setAttribute("tc-style", tags.join(" "));
      },
      clear() {
        el.removeAttribute("tc-style");
      },
      toString() {
        return el.getAttribute("tc-style") || "";
      },
      getReferences() {
        return (el.getAttribute("tc-style") || "")
          .split(/\s+/)
          .filter(Boolean)
          .map((tag) => customElements.get(tag))
          .filter(Boolean);
      },
    };
  },
  configurable: true,
});

const controllerInjects = new Map<any, any>();
const injectService = Symbol("injectService");
const controllerUniqueId = {
  counter: 0,
}

function normalizePropsKeys(tag: string, props: { [key: string]: any }): { [key: string]: any } {
  if (tag != 'svg' && tag !== 'math' && tag !== 'path') return props;
  const normalizedProps: { [key: string]: any } = {};
  for (const [key, value] of Object.entries(props)) {
    if (key === "className") {
      normalizedProps["class"] = value;
    } else if (key === "htmlFor") {
      normalizedProps["for"] = value;
    } else {
      if (key.includes("-")) {
        const camelCaseKey = key.replace(/-([a-zA-Z])/g, (_, char) => char.toUpperCase());
        normalizedProps[camelCaseKey] = value
      } else
        normalizedProps[key] = value;
    }
  }
  return normalizedProps;
}

function isSvgElement(tag: string): boolean {
  switch (tag) {
    case "svg":
    case "math":
    case "path":
      return true;
    default:
      return false;
  }
}

function createElementTag(tag: string, props?: { [key: string]: any }): HTMLElement {
  if (!isSvgElement(tag)) return document.createElement(tag);
  let element: HTMLElement;
  if (tag === "svg") element = new SvgElement(props) as unknown as HTMLElement;
  if (tag === "math") element = document.createElementNS("http://www.w3.org/1998/Math/MathML", "math") as unknown as HTMLElement;
  if (tag === "path") {
    console.warn("The 'path' tag is not supported as a direct element. Returning an empty SVG element instead.");
    element = document.createElementNS("http://www.w3.org/2000/svg", "path") as unknown as HTMLElement;
  }
  for (const [key, value] of Object.entries(props || {})) {
    if (key === "style") {
      for (const [styleKey, styleValue] of Object.entries(value)) {
        element.style.setProperty(styleKey, styleValue as any);
      }
    } else {
      element.setAttribute(key, value as any);
    }
  }
  return element;
}

const TypeComposer = {
  defineElement(name: string, constructor: CustomElementConstructor, options?: ElementDefinitionOptions): void {
    if (customElements.get(name)) {
      return;
    }
    Component.mergeVariant(constructor, Object.getPrototypeOf(constructor.prototype).constructor);
    customElements.define(name, constructor, options);
  },
  createElement: (tag: any, props: any, ...children: any[]): any => {
    props = normalizePropsKeys(tag, props || {});
    children = children.filter((c) => c !== null && c !== undefined && c !== false && c !== true);
    const isComponent = tag?.prototype instanceof Node;
    const parentElement = props?.[TypeComposer.parentComponentSymbol];
    if (props) {
      delete props[TypeComposer.parentComponentSymbol];
    }
    if (typeof tag === "string" || isComponent) {
      if (tag === "fragment") {
        const fragment = document.createDocumentFragment();
        fragment['onCreate'] = props?.onCreate || (() => { });
        fragment[parentComponentSymbol] = parentElement;
        for (const child of children) {
          if (Array.isArray(child)) {
            fragment.append(...child);
          } else if (child instanceof Node || typeof child === "string") {
            fragment.append(child);
          }
        }
        return fragment;
      }
      const isSvg = isSvgElement(tag);
      const key: { key: string; controller: { getCache: (key: string) => any; setCache: (key: string, value: any) => void } } = props?.key;
      const isValideKey = key && typeof key === "object" && key["controller"] && key["controller"]["getCache"] && key["controller"]["setCache"];
      if (isValideKey) {
        const cacheElement = key.controller.getCache(key.key);
        if (cacheElement) return cacheElement;
      }
      const onInit = props?.onInit;
      const style = props?.style;
      const refKey = props?.ref;
      const className = props?.className || props?.class;

      if (!isSvg) {
        delete props?.className;
        delete props?.class;
      }
      delete props?.onInit;
      delete props?.ref;
      delete props?.key;
      delete props?.visible;
      if (style) props.style = {};
      const ElementType: { [key: string]: any } = props || {};
      const el = isComponent ? new tag(ElementType) : createElementTag(tag, props);
      el[parentComponentSymbol] = parentElement;
      if (isValideKey) key.controller.setCache(key.key, el);
      if (style) el.setStyle(style);
      if (className && !isSvg) el.className = className;
      if (refKey) refKey(el);
      Component.applyProps(el, ElementType);
      const appendChild = (parent: Element, child: any) => {
        if (child === null || child === undefined) return;
        if (child instanceof Function) {
          child = child();
        }
        if (typeof ref === "function" && child instanceof ref) {
          // @ts-ignore
          parent.append(child);
        } else if (Array.isArray(child)) {
          child.forEach((c) => appendChild(parent, c));
        } else if (child instanceof Node) {
          parent.appendChild(child);
        } else if (child !== null && child !== undefined) {
          parent.appendChild(document.createTextNode(child.toString()));
        }
      };

      children.forEach((c) => appendChild(el, c));
      if (onInit) onInit();
      return el;
    }

    return tag({ ...props, children });
  },
  createFragment: (...children: any[]): DocumentFragment => {
    const fragment = document.createDocumentFragment();
    fragment.append(...children);
    return fragment;
  },
  hasInject: <T extends new (...args: any[]) => any>(classType: T): boolean => {
    return TypeComposer.injectServices.has(classType);
  },
  inject: <T extends new (...args: any[]) => any>(classType: T, type: InjectedType = InjectedType.ROOT, component?: Component, variantName?: string): InstanceType<T> => {
    if (!TypeComposer.injectServices.has(classType)) {
      throw new Error(`Service ${classType.name} is not registered. Please use the @Service decorator to register it.`);
    }
    if (type === InjectedType.ROOT) {
      if (controllerInjects.has(classType)) {
        return controllerInjects.get(classType);
      }
      const instance = new classType();
      controllerInjects.set(classType, instance);
      return instance;
    } else if (type === InjectedType.SELF) {
      const instance = new classType();
      if (component) {
        if (!component[injectService]) {
          component[injectService] = new Map<any, any>();
        }
        component[injectService].set(classType, instance);
      }
      return instance;
    } else {
      const findInject = (comp: Component) => {
        if (!comp) return null;
        const instance = comp[injectService]?.get(classType);
        if (instance) return instance;
        return findInject(comp[parentComponentSymbol]);
      };
      const instance = findInject(component!);
      if (instance && variantName && component) {
        Object.defineProperty(component, variantName, {
          value: instance,
          writable: false,
          enumerable: true,
          configurable: true,
        });
      }
      return instance;
    }
  },
  deepCopy: deepCopy,
  computed: computed,
  injectTemplate: (element: Component) => {
    if (element && element?.template && typeof element.template === "function") {
      const templateResult = element.template();
      if (templateResult) {
        element.append(templateResult);
      }
    }
  },
  generateUniqueId: (prefix?: string) => {
    const raw = window.crypto?.getRandomValues
      ? crypto.getRandomValues(new Uint32Array(1))[0]
      : (Math.random() * Number.MAX_SAFE_INTEGER) | 0;

    const code = raw.toString(36).padStart(4, "0").slice(-4);
    return `${prefix ? prefix + "-" : ""}${controllerUniqueId.counter++}${code}`;
  },
  initComponent: function (element: Node, parent: Node) {
    if (element instanceof Node && !element[parentComponentSymbol]) {
      // @ts-ignore
      element[parentComponentSymbol] = parent;
      // @ts-ignore
      element.onCreate?.();
      element.childNodes.forEach((node) => TypeComposer.initComponent(node, element));
    }
  },
  Fragment: "fragment",
  parentComponentSymbol: parentComponentSymbol,
  injectServices: new Set<any>(),
};

(globalThis as any).TypeComposer = TypeComposer;
(globalThis as any).C = computed;

export type AsyncComponentResolveResult<T = Component> =
  | T
  | {
    default: T;
  };

export type AsyncComponentLoader<T = any> = () => Promise<AsyncComponentResolveResult<T>>;

export const componentProps = Symbol("componentProps");

export class Component extends HTMLElement implements IComponent {
  static readonly TAG: string = "tc-component";

  constructor(props?: ElementType) {
    super();
    Component.initComponent(this, Component, props);
  }

  public static async applyProps<T extends HTMLElement>(element: T, props?: ElementType, ignoreStyle: boolean = false): Promise<void> {
    const hasProxy = Object.hasOwn(element.style, "styleRef");
    if (!hasProxy) {
      const style = element.style;
      // @ts-ignore
      style["styleRef"] = styleRef;
      const customStyle = new Proxy(style, {
        get(target, property: string) {
          const value = Reflect.get(target, property);
          return typeof value === "function" ? value.bind(target) : value;
        },
        set(target, property: string, value: any) {
          if (typeof ref === "function" && value instanceof ref) {
            // @ts-ignore
            value.subscribe(target, property);
          } else {
            // @ts-ignore
            Reflect.set(target, property, value);
          }
          return true;
        },
      }) as StyleProperties;
      Object.defineProperty(element, "style", {
        get: () => customStyle,
      });
    }
    if (props) {
      // @ts-ignore
      // const isStyle = props?.style !== undefined;
      for (const [key, propValue] of Object.entries(props)) {
        if (propValue === undefined || propValue === null) continue;
        switch (key) {
          case "key":
            (element as any).key = propValue;
            break;
          case "onInit":
            if (typeof propValue === "function") {
              (element as any).onInit = () => propValue();
            }
            break;
          case "style":
            (element as any).setStyle(propValue as StyleProperties);
            break;
          case "itemLoading":
            (element as any).setAttribute("item-loading", propValue as string);
            break;
          case "children":
            if (Array.isArray(propValue)) (element as any).append(...(propValue.filter(Boolean) as any));
            else (element as any).append(propValue as any);
            break;
          case "for":
            (element as any).setAttribute("for", propValue as string);
            break;
          case "className":
            element.addClassName(propValue as string);
            break;
          case "text":
            element.innerText = propValue as string;
            break;
          case "html":
            element.innerHTML = propValue as string;
            break;
          default:
            if (key in element && propValue) {
              try {
                (element as any)[key] = propValue;
                if (propValue === undefined) (element as any).removeAttribute(key);
              } catch { }
            }
        }
      }
    }
  }

  public static initComponent(thisObj: any, constructorObj: any, props?: ElementType): void {
    if (thisObj.constructor === constructorObj) {
      Component.applyProps(thisObj, thisObj[componentProps] || props);
      thisObj?.onInit();
      if (thisObj[componentProps]) delete thisObj[componentProps];
      return;
    } else if (props) {
      thisObj[componentProps] = props;
    }
    Component.applyProps(thisObj, props);
  }

  public static createElement(html: string): HTMLElement {
    const element = document.createElement("div");
    element.innerHTML = html;
    return (element?.children[0] || element) as HTMLElement;
  }

  public static setVariant(element: ComponentType, variant: string, apply: (element: IComponent) => void): void {
    if (!variants.has(element)) {
      variants.set(element, new Map());
    }
    const map = variants.get(element);
    if (map) {
      map.set(variant, apply);
    }
  }

  public static getVariant(element: ComponentType, variant: string): ((element?: IComponent) => void) | undefined {
    const map = variants.get(element);
    let action: any = undefined;
    if (map) {
      action = map.get(variant);
    }
    if (!action) {
      const v = mergeVariants.get(element);
      if (!v) return action;
      const varia = v.get(variant) || v.get(variantAll);
      if (varia) return Component.getVariant(varia, variant);
    }
    return action;
  }

  public static getVariants(element: ComponentType): string[] {
    const map = variants.get(element);
    if (!map) return [];
    return Array.from(map.keys());
  }

  public static removeVariant(element: ComponentType, variant: string): void {
    const map = variants.get(element);
    if (map) {
      map.delete(variant);
    }
  }

  public static mergeVariant(element: ComponentType, src: ComponentType, ...variant: string[]) {
    if (!mergeVariants.has(element)) {
      mergeVariants.set(element, new Map());
    }
    const map = mergeVariants.get(element);
    if (map) {
      if (variant && variant.length) {
        for (const v of variant) map.set(v, src);
      } else map.set(variantAll, src);
    }
  }

  /**
   * 
   * @param source 
   * @param options
   * @example  Component.lazyLoad(() => import("./MyComponent"), { props: { foo: "bar" } });
   * @returns 
   */
  public static lazyLoad<T extends any>(
    source: AsyncComponentLoader<T>,
    options?: {
      props?: { [key: string]: any };
      fallback?: Component;
    }
  ): Component {
    const component = options?.fallback || new Component();
    source().then((module) => {
      // @ts-ignore
      const TestLazy = module.default;
      const parent = component.parentElement as HTMLElement;
      if (parent) {
        parent.replaceChild(new TestLazy(options?.props), component);
      }
    });
    return component;
  }
}

(globalThis as any).Component = Component;
TypeComposer.defineElement(Component.TAG, Component);

const isValideRef = (value: any) =>
  value &&
  typeof value === "object" &&
  (value instanceof RefString ||
    value instanceof RefNumber ||
    value instanceof RefBoolean ||
    value instanceof RefList ||
    value instanceof RefMap ||
    value instanceof RefSet);

try {
  const consolecheck = (callback: (message: any, ...optionalParams: any[]) => void, message?: any, ...optionalParams: any[]) => {
    if (isValideRef(message)) message = message.valueOf();
    for (let i = 0; i < optionalParams.length; i++) {
      if (isValideRef(optionalParams[i])) {
        optionalParams[i] = optionalParams[i].valueOf();
      }
    }
    callback(message, ...optionalParams);
  };
  const originalConsoleLog = console.log;
  console.log = function (message?: any, ...optionalParams: any[]) {
    consolecheck(originalConsoleLog, message, ...optionalParams);
  };

  const originalConsoleError = console.error;
  console.error = function (message?: any, ...optionalParams: any[]) {
    consolecheck(originalConsoleError, message, ...optionalParams);
  };

  const originalConsoleWarn = console.warn;
  console.warn = function (message?: any, ...optionalParams: any[]) {
    consolecheck(originalConsoleWarn, message, ...optionalParams);
  };

  const originalConsoleInfo = console.info;
  console.info = function (message?: any, ...optionalParams: any[]) {
    consolecheck(originalConsoleInfo, message, ...optionalParams);
  };
} catch (_e) { }

WeakRef.prototype.equals = function (value: WeakRef<any>) {
  return this.deref() === value.deref();
};

Object.defineProperty(Element.prototype, "onInit", {
  value: function () { },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "getElementById", {
  value: function (id: string): HTMLElement | null {
    return this.querySelector(`#${id}`);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

function basePrototypeRefInjection<ElementPrototype>(prototype: ElementPrototype) {
  Object.defineProperty(prototype, "value", {
    get: function () {
      return this.valueOf();
    },
    set: function (value) {
      this.valueOf(value);
    },
  });
  Object.defineProperty(prototype, "subscribe", {
    value: function (target: (arg: string) => void): undefined {
      return undefined;
    },
  });
  Object.defineProperty(prototype, "unsubscribe", {
    value: function (target: (arg: string) => void): undefined {
      return undefined;
    },
  });
}

basePrototypeRefInjection(String.prototype);
basePrototypeRefInjection(Number.prototype);
basePrototypeRefInjection(Boolean.prototype);
basePrototypeRefInjection(Array.prototype);
basePrototypeRefInjection(Map.prototype);
basePrototypeRefInjection(Set.prototype);

function componentInjectionValue<ElementPrototype>(prototype: ElementPrototype) {
  const original = Object.getOwnPropertyDescriptor(prototype, "value");
  if (!original) return;
  Object.defineProperty(prototype, "value", {
    set: function (value: refString) {
      if (typeof ref === "function" && value instanceof ref) {
        // @ts-ignore
        const onInput = () => (value.value = this.value);
        this.addEventListener("input", onInput);
        value.subscribe(this, "value", () => this.removeEventListener("input", onInput));
      } else {
        original.set.call(this, value);
      }
    },
  });
}

function componentInjectionChecked<ElementPrototype>(prototype: ElementPrototype) {
  const original = Object.getOwnPropertyDescriptor(prototype, "checked");
  if (!original) return;
  Object.defineProperty(prototype, "checked", {
    set: function (value: refBoolean) {
      if (typeof ref === "function" && value instanceof ref) {
        const onInput = () => (value.value = this.checked);
        this.addEventListener("input", onInput);
        this.subscribe(this, "checked", () => this.removeEventListener("input", onInput));
      } else {
        original.set.call(this, value);
      }
    },
  });
}

function componentInjectionDisabled<ElementPrototype>(prototype: ElementPrototype) {
  Object.defineProperty(prototype, "disabled", {
    get: function () {
      return this.hasAttribute("disabled");
    },
    set: function (value: refBoolean) {
      if (typeof ref === "function" && value instanceof ref) value.subscribe(this, "disabled");
      else {
        if (value) this.setAttribute("disabled", "");
        else this.removeAttribute("disabled");
      }
    },
  });
}

function componentInjectionHidden<ElementPrototype>(prototype: ElementPrototype) {
  Object.defineProperty(prototype, "hidden", {
    get: function () {
      return this.hasAttribute("hidden");
    },
    set: function (value: refBoolean) {
      if (typeof ref === "function" && value instanceof ref) value.subscribe(this, "hidden");
      else {
        if (value) this.setAttribute("hidden", "");
        else this.removeAttribute("hidden");
      }
    },
  });
}

function isWritable(descriptor) {
  if (!descriptor || typeof descriptor?.value == "function") {
    return false;
  }

  if ("value" in descriptor) {
    return !!descriptor.writable;
  }

  if ("get" in descriptor || "set" in descriptor) {
    return typeof descriptor.set === "function";
  }

  return false;
}

function componentInjectionVariableController<ElementPrototype>(prototype: ElementPrototype, propertyName: PropertyKey) {
  const original = getOwnPropertyDescriptor(prototype, propertyName);
  if (!isWritable(original)) return;
  Object.defineProperty(prototype, propertyName, {
    set: function (value: any) {
      if (typeof ref === "function" && value instanceof ref) {
        (value as ref).subscribe(this, propertyName?.toString());
      } else original.set.call(this, value?.valueOf());
    },
  });
}

function getOwnPropertyDescriptor(prototype: any, propertName: PropertyKey): PropertyDescriptor | undefined {
  if (prototype == null) return undefined;
  const d = Object.getOwnPropertyDescriptor(prototype, propertName) || getOwnPropertyDescriptor(Object.getPrototypeOf(prototype), propertName);
  return d;
}

function componentInjectionController<ElementPrototype>(prototype: ElementPrototype, propertNames?: PropertyKey[]) {
  if (propertNames == undefined) propertNames = Object.getOwnPropertyNames(prototype);
  if (!propertNames.includes("disabled")) componentInjectionDisabled(prototype);
  if (!propertNames.includes("hidden")) componentInjectionHidden(prototype);
  for (const propertName of propertNames) {
    if (propertName == "value") componentInjectionValue(prototype);
    else if (propertName == "checked") componentInjectionChecked(prototype);
    else componentInjectionVariableController(prototype, propertName);
  }
}

componentInjectionController(Element.prototype);
componentInjectionController(HTMLElement.prototype);
componentInjectionController(HTMLButtonElement.prototype);
componentInjectionController(HTMLInputElement.prototype);
componentInjectionController(HTMLTextAreaElement.prototype);
componentInjectionController(HTMLImageElement.prototype);

Object.defineProperty(Element.prototype, "variant", {
  get: function () {
    return this.getAttribute("variant") || "default";
  },
  set: function (v: "default" | string) {
    // @ts-ignore
    if (typeof ref === "function" && v instanceof ref) {
      // @ts-ignore
      v.subscribe(this, "variant");
    } else {
      v = v?.toString()?.trim() || "default";
      if (v == "default" || v == undefined || v.trim().length == 0) this.removeAttribute("variant");
      else {
        this.setAttribute("variant", v);
      }
      Component.getVariant(this.constructor as ComponentType, v)?.(this);
    }
  },
});

Object.defineProperty(Element.prototype, "connectedCallback", {
  value: function () {
    this.dispatchEvent(new CustomEvent("onConnected", { bubbles: false, cancelable: true }));
    this?.onConnected();
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "disconnectedCallback", {
  value: function () {
    this.dispatchEvent(new CustomEvent("onDisconnected", { bubbles: false, cancelable: true }));
    this?.onDisconnected();
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(window, "scoped", {
  value: function (target: any): any { },
  writable: true,
  configurable: true,
  enumerable: true,
});

try {
  const originalButton = Object.getOwnPropertyDescriptor(HTMLButtonElement.prototype, "type").set;

  Object.defineProperty(HTMLButtonElement.prototype, "onfile", {
    value: function (this: HTMLButtonElement, fileList: FileList) { },
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(HTMLButtonElement.prototype, "accept", {
    get: function () {
      return this.getAttribute("accept") || "";
    },
    set: function (value: string) {
      this.setAttribute("accept", value);
    },
  });

  Object.defineProperty(HTMLButtonElement.prototype, "multiple", {
    get: function () {
      return this.hasAttribute("multiple");
    },
    set: function (value: boolean) {
      if (value) this.setAttribute("multiple", "");
      else this.removeAttribute("multiple");
    },
  });

  Object.defineProperty(HTMLButtonElement.prototype, "type", {
    set: function (value: "submit" | "reset" | "button" | "file") {
      if (this.__onButtonFile__) {
        if (this.__input_file__) this.removeChild(this.__input_file__);
        this.__input_file__ = undefined;
        this.removeEventListener("click", this.__onButtonFile__);
      }
      if (value == "file") {
        this.__input_file__ = new InputElement({ type: "file", style: { display: "none" } });
        this.__input_file__.onchange = (event: any) => {
          this.onfile(event.target.files);
          event.stopPropagation();
          event.preventDefault();
        };
        this.__input_file__.onclick = (event: any) => {
          this.removeChild(this.__input_file__);
          event.stopPropagation();
        };
        this.__onButtonFile__ = () => {
          this.__input_file__.accept = this.accept;
          this.__input_file__.multiple = this.multiple;
          this.appendChild(this.__input_file__);
          this.__input_file__.click();
        };
        this.addEventListener("click", this.__onButtonFile__);
      }
      originalButton.call(this, value);
    },
  });
} catch (__) { }

Object.defineProperty(Element.prototype, "onInit", {
  value: function () { },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "getParent", {
  value: function (): HTMLElement | null {
    return this.parentElement;
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "onConnected", {
  value: function () { },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "onDisconnected", {
  value: function () { },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "onCreate", {
  value: function () { },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "addClassName", {
  value: function (...names: string[]) {
    for (const name of names) {
      const strs = name.match(/\S+/g) || [];
      if (strs.length > 0) this.classList.add(...strs);
    }
  },
  writable: true,
  configurable: true,
  enumerable: true,
});
// remove class
Object.defineProperty(Element.prototype, "removeClassName", {
  value: function (...names: string[]) {
    for (const name of names) {
      const strs = name.match(/\S+/g) || [];
      if (strs.length > 0) this.classList.remove(...strs);
    }
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "setStyle", {
  value: function (style: StyleProperties) {
    for (const [key, value] of Object.entries(style)) {
      (this.style as any)[key] = value;
    }
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "onEvent", {
  value: function (type: string, listener: EventHandler, options?: boolean | AddEventListenerOptions | undefined): void {
    EventComponent.addEventListener(this, type, listener, options);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "createEvent", {
  value: function (type: string, ...data: any[]): boolean {
    return EventComponent.createEvent(type, ...data);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "removeEvent", {
  value: function (type: string): void {
    EventComponent.removeEventListener(this, type);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "removeEvents", {
  value: function (): void {
    EventComponent.removeEventListeners(this);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "emitEvent", {
  value: function (type: string, ...params: any[]): boolean {
    return EventComponent.emitEvent(type, ...params);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

Object.defineProperty(Element.prototype, "deleteEvent", {
  value: function (type: string): void {
    EventComponent.deleteEvent(type);
  },
  writable: true,
  configurable: true,
  enumerable: true,
});

function replaceElements(parentNode: HTMLElement, start: Comment, end: Comment, newElements: (HTMLElement | string)[]): void {
  const childNodes = Array.from(parentNode.childNodes);
  const startIndex = childNodes.indexOf(start);
  const endIndex = childNodes.indexOf(end);
  if (!Array.isArray(newElements)) newElements = [newElements];
  // @ts-ignore
  newElements = newElements.filter(Boolean).map((e) => (e instanceof Node ? e : document.createTextNode(e?.toString() || e)));
  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) return;

  const existingElements = childNodes.slice(startIndex + 1, endIndex);
  const removeElements = existingElements.filter((e) => !newElements.find((ne) => ne === e));
  const keepElements = existingElements.filter((e) => newElements.find((ne) => ne === e));
  const actions: { element: HTMLElement; action: "keep" | "insert"; before: any }[] = [];
  for (const element of removeElements) element.remove();
  for (const [index, element] of newElements.entries()) {
    if (!element) continue;
    // const indexInKeep = getIndexInKeepElements(element, keepElements);
    // const indexInNew = newElements.length - newElements.indexOf(element);
    actions.unshift({
      element: element as HTMLElement,
      action: keepElements[index] === element ? "keep" : "insert",
      before: newElements[index + 1] ? newElements[index + 1] : end,
    });
  }
  for (const action of actions) {
    const { element, action: act, before } = action;
    if (act === "keep") continue;
    if (act === "insert") parentNode.insertBefore(element, before);
  }
}


function onCreateConnected(node: any, parentElement: Node, isConnected: boolean = parentElement.isConnected) {
  if (node && parentElement && isConnected && node instanceof Node && !node[parentComponentSymbol]) {
    // @ts-ignore
    node[parentComponentSymbol] = parentElement;
    // @ts-ignore
    node.onCreate?.();
    node.childNodes.forEach((childNode: Node) => onCreateConnected(childNode, node, isConnected));
  }
}

const originalAppend = Element.prototype.append;
// append
Element.prototype.append = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this);
  }
  const isRef = nodes.find((node) => typeof ref === "function" && node instanceof ref);
  if (isRef) {
    for (const n of nodes) {
      if (typeof ref === "function" && n instanceof ref) {
        const r: ref<HTMLElement[]> = n as ref<HTMLElement[]>;
        const start = new Comment(`ref:${r.id}:start`);
        const end = new Comment(`ref:${r.id}:end`);
        originalAppend.call(this, start, end);
        r.subscribe((value) => replaceElements(this, start, end, value));
      } else {
        originalAppend.call(this, n as any);
      }
    }
  } else originalAppend.call(this, ...nodes);
};

const originalAppendFragment = DocumentFragment.prototype.append;
DocumentFragment.prototype.append = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this);
  }
  originalAppendFragment.call(this, ...nodes);
};

const originalPrependFragment = DocumentFragment.prototype.prepend;
DocumentFragment.prototype.prepend = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this);
  }
  originalPrependFragment.call(this, ...nodes);
};

const originalPrepend = Element.prototype.prepend;
Element.prototype.prepend = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this);
  }
  originalPrepend.call(this, ...nodes);
};

const originalAppendChild = Element.prototype.appendChild;

Element.prototype.appendChild = function <T extends Node>(node: T): T {
  onCreateConnected(node, this);
  return originalAppendChild.call(this, node);
}

const originalInsertBefore = Element.prototype.insertBefore;

Element.prototype.insertBefore = function <T extends Node>(newNode: T, referenceNode: Node | null): T {
  onCreateConnected(newNode, this);
  return originalInsertBefore.call(this, newNode, referenceNode);
};

//replaceChild
const originalReplaceChild = Element.prototype.replaceChild;
// @ts-ignore
Element.prototype.replaceChild = function <T extends Node>(newChild: T, oldChild: Node): T {
  onCreateConnected(newChild, this);
  return originalReplaceChild.call(this, newChild, oldChild);
}

// replaceWith
const originalReplaceWith = Element.prototype.replaceWith;
Element.prototype.replaceWith = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this.parentElement!);
  }
  originalReplaceWith.call(this, ...nodes);
};

// insertBefore
const originalInsertAdjacentElement = Element.prototype.insertAdjacentElement;
Element.prototype.insertAdjacentElement = function (position: InsertPosition, element: Element): Element | null {
  onCreateConnected(element, this);
  return originalInsertAdjacentElement.call(this, position, element);
};

// before
const originalBefore = Element.prototype.before;
Element.prototype.before = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this.parentElement!);
  }
  originalBefore.call(this, ...nodes);
}

// after
const originalAfter = Element.prototype.after;
Element.prototype.after = function (...nodes: (Node | string | ref)[]) {
  for (const node of nodes) {
    onCreateConnected(node, this.parentElement!);
  }
  originalAfter.call(this, ...nodes);
};

Window.prototype.getTheme = function (): string {
  return localStorage.getItem("theme") || "light";
};

Window.prototype.setTheme = function (theme: string): void {
  const html = document.querySelector("html");
  html?.setAttribute("data-theme", theme);
  localStorage.setItem("theme", theme);
};

Array.prototype.clear = function () {
  this.length = 0;
};

{
  Object.defineProperty(SVGElement.prototype, "complete", {
    value: false,
    writable: true,
    configurable: true,
    enumerable: true,
  });

  Object.defineProperty(SVGElement.prototype, "src", {
    get: function () {
      return this.getAttribute("src") || "";
    },
    set: function (value: string) {
      if (value) this.setAttribute("src", value);
      else this.removeAttribute("src");
    },
  });
}

// className
const originalClassName = Object.getOwnPropertyDescriptor(Element.prototype, "className");
Object.defineProperty(Element.prototype, "className", {
  get: function () {
    return originalClassName?.get?.call(this);
  },
  set: function (value: string | ref<string>) {
    if (typeof ref === "function" && value instanceof ref) {
      value.subscribe(this, "className");
    } else {
      originalClassName?.set?.call(this, value);
    }
  },
});


export interface HTMLComponent {
  style?: StyleProperties;
  ref?: HTMLElement;
  children?: Node[];
  className?: string | ref<string>;
  onabort?: (event: UIEvent) => void;
  onauxclick?: (event: MouseEvent) => void;
  onbeforeinput?: (event: InputEvent) => void;
  onblur?: (event: FocusEvent) => void;
  oncanplay?: (event: Event) => void;
  oncanplaythrough?: (event: Event) => void;
  onchange?: (event: Event) => void;
  onclick?: (event: MouseEvent) => void;
  onclose?: (event: Event) => void;
  oncontextmenu?: (event: MouseEvent) => void;
  oncopy?: (event: ClipboardEvent) => void;
  oncuechange?: (event: Event) => void;
  oncut?: (event: ClipboardEvent) => void;
  ondblclick?: (event: MouseEvent) => void;
  ondrag?: (event: DragEvent) => void;
  ondragend?: (event: DragEvent) => void;
  ondragenter?: (event: DragEvent) => void;
  ondragleave?: (event: DragEvent) => void;
  ondragover?: (event: DragEvent) => void;
  ondragstart?: (event: DragEvent) => void;
  ondrop?: (event: DragEvent) => void;
  ondurationchange?: (event: Event) => void;
  onemptied?: (event: Event) => void;
  onended?: (event: Event) => void;
  onerror?: (event: Event) => void;
  onfocus?: (event: FocusEvent) => void;
  onformdata?: (event: FormDataEvent) => void;
  oninput?: (event: InputEvent) => void;
  oninvalid?: (event: Event) => void;
  onkeydown?: (event: KeyboardEvent) => void;
  onkeypress?: (event: KeyboardEvent) => void;
  onkeyup?: (event: KeyboardEvent) => void;
  onload?: (event: Event) => void;
  onloadeddata?: (event: Event) => void;
  onloadedmetadata?: (event: Event) => void;
  onloadstart?: (event: Event) => void;
  onmousedown?: (event: MouseEvent) => void;
  onmouseenter?: (event: MouseEvent) => void;
  onmouseleave?: (event: MouseEvent) => void;
  onmousemove?: (event: MouseEvent) => void;
  onmouseout?: (event: MouseEvent) => void;
  onmouseover?: (event: MouseEvent) => void;
  onmouseup?: (event: MouseEvent) => void;
  onpaste?: (event: ClipboardEvent) => void;
  onpause?: (event: Event) => void;
  onplay?: (event: Event) => void;
  onplaying?: (event: Event) => void;
  onprogress?: (event: ProgressEvent) => void;
  onratechange?: (event: Event) => void;
  onreset?: (event: Event) => void;
  onresize?: (event: UIEvent) => void;
  onscroll?: (event: Event) => void;
  onsecuritypolicyviolation?: (event: SecurityPolicyViolationEvent) => void;
  onseeked?: (event: Event) => void;
  onseeking?: (event: Event) => void;
  onselect?: (event: Event) => void;
  onslotchange?: (event: Event) => void;
  onstalled?: (event: Event) => void;
  onsubmit?: (event: SubmitEvent) => void;
  onsuspend?: (event: Event) => void;
  ontimeupdate?: (event: Event) => void;
  ontoggle?: (event: Event) => void;
  onvolumechange?: (event: Event) => void;
  onwaiting?: (event: Event) => void;
  onwheel?: (event: WheelEvent) => void;
  [key: string]: any;
}

type ExtendedRequestCache = RequestCache | "localstorage" | "session-storage" | "cookie";

const Fetch: {
  defaultHeaders?: HeadersInit | (() => HeadersInit);
  defaultCredentials?: RequestCredentials;
  invalidateCache: (key: string) => void;
} = {
  defaultHeaders: undefined,
  invalidateCache(key: string) {
    if (!key) return;
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
    document.cookie = `${encodeURIComponent(key)}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/`;
  },
};

(globalThis as any).Fetch = Fetch;

const originalFetch = globalThis.fetch.bind(globalThis);

function getRequestCacheKey(input: RequestInfo | URL, init?: RequestInit): string {
  const request = input instanceof Request ? input : new Request(input, init);
  return request.url;
}

function getStorage(type: ExtendedRequestCache): Storage | undefined {
  if (type === "localstorage") return localStorage;
  if (type === "session-storage") return sessionStorage;
  return undefined;
}

function readCookie(key: string): string | undefined {
  const encodedKey = encodeURIComponent(key);
  const entry = document.cookie.split("; ").find((cookie) => cookie.startsWith(`${encodedKey}=`));
  return entry ? decodeURIComponent(entry.slice(encodedKey.length + 1)) : undefined;
}

function writeCookie(key: string, value: string): void {
  document.cookie = `${encodeURIComponent(key)}=${encodeURIComponent(value)}; path=/`;
}

globalThis.fetch = async (input: RequestInfo | URL | ref<string>, init: RequestInit = {}): Promise<Response> => {
  const requestInput = (input instanceof ref ? String(input.valueOf()) : input) as RequestInfo | URL;
  const cacheType = (init.cache || "default") as ExtendedRequestCache;
  const requestInit = { ...init };
  delete requestInit.params;
  delete requestInit.refKey;
  delete requestInit.transform;
  if (cacheType === "localstorage" || cacheType === "session-storage" || cacheType === "cookie") {
    requestInit.cache = "no-store";
  }

  let requestUrl = getRequestCacheKey(requestInput, requestInit);
  if (init.params) {
    const url = new URL(requestUrl, globalThis.location?.href);
    for (const [key, value] of Object.entries(init.params)) {
      if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    }
    requestUrl = url.toString();
  }

  const headers = Fetch.defaultHeaders
    ? typeof Fetch.defaultHeaders === "function"
      ? Fetch.defaultHeaders()
      : Fetch.defaultHeaders
    : undefined;
  const response = await originalFetch(requestUrl, {
    ...requestInit,
    headers: { ...headers, ...requestInit.headers },
    credentials: requestInit.credentials || Fetch.defaultCredentials,
  });

  const { refKey, transform } = init;
  if (refKey && response.ok) {
    const clone = response.clone();
    const contentType = clone.headers.get("content-type") || "";
    const rawData = contentType.includes("application/json") ? await clone.json() : await clone.text();
    const data = transform ? await transform(rawData) : rawData;
    const storage = getStorage(cacheType);
    if (storage) storage.setItem(requestUrl, JSON.stringify(data));
    else if (cacheType === "cookie") writeCookie(requestUrl, JSON.stringify(data));

    const currentRef = Ref.get<any>(refKey);
    if (currentRef && typeof currentRef === "object" && "update" in currentRef && typeof currentRef.update === "function") {
      currentRef.update(data);
    } else {
      Ref.set(refKey, ref(data));
    }
    Ref.setStatus(refKey, response.status.toString());
  }

  return response;
};

String.prototype.toNumber = function (): number {
  // @ts-ignore
  return new Number(this).valueOf();
};

String.prototype.toInt = function (radix?: number): number {
  // @ts-ignore
  return parseInt(this, radix);
};

String.prototype.toDate = function (): Date {
  // @ts-ignore
  return new Date(this);
};

import { __App__ } from "./app";
export * from "../core/ref";

export type App = __App__;
export const App = new __App__();


export { };
