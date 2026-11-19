import { registerWebModule, NativeModule } from 'expo';

// LinquiqNoiseSuppressionModule is not available on the web platform.
class LinquiqNoiseSuppressionModule extends NativeModule<{}> {}

export default registerWebModule(LinquiqNoiseSuppressionModule, 'LinquiqNoiseSuppressionModule');
