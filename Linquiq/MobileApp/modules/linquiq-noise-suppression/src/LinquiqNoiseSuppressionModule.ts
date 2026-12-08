
import { NativeModule, requireNativeModule } from 'expo';

declare class LinquiqNoiseSuppressionModule extends NativeModule<{}> {
  startRecording(): Promise<string>;
  stopRecording(): Promise<string>;
}

export default requireNativeModule<LinquiqNoiseSuppressionModule>(
  'LinquiqNoiseSuppression'
);
