/// <reference types="nativewind/types" />

declare module "whisper.rn"; 

declare module '*.bin' { 
    const value: any;
    export default value;
}

declare class TextEncoder {
  readonly encoding: string;
  encode(input?: string): Uint8Array;
}