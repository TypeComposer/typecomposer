declare global {
  interface ComponentEvent extends Event {}

  interface ComponentEventMap {
    [type: string]: ComponentEvent;
  }

  type EventHandler = EventListenerOrEventListenerObject;

  interface Element {
    onInit(): void;
    onCreate(): void;
    template(): HTMLElement;
    append(...nodes: (Node | string)[]): void;
    addClassName(...names: string[]): void;
    removeClassName(...names: string[]): void;
    setStyle(styles: object): void;
    onConnected(): void;
    onDisconnected(): void;
    onEvent(
      type: string,
      listener: EventHandler,
      options?: boolean | AddEventListenerOptions,
    ): void;
    createEvent(type: string, ...data: any[]): boolean;
    removeEvent(type: string): void;
    removeEvents(): void;
    emitEvent(type: string, ...params: any[]): boolean;
    deleteEvent(type: string): void;
    getParent<T extends Element = HTMLElement>(): T | null;
    getElementById(id: string): Element | null;
  }

  interface IComponent extends HTMLElement {}

  interface IComponentConstructor {
    readonly TAG: string;
    new (...args: any[]): IComponent;
  }

  type ComponentType = typeof HTMLElement | IComponentConstructor;
}

export {};
