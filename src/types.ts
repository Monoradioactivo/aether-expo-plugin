export interface AetherCodePushPluginProps {
  iosDeploymentKey: string;
  androidDeploymentKey: string;
  serverUrl?: string;
  publicKey?: string;
  additionalPublicKeys?: (string | undefined)[];
}
