export interface FormattedBuildInfo {
  version: string;
  buildNumber: number;
  buildLabel: string;
  formattedTime: string;
  isoTime: string;
}

export function getFormattedBuildInfo(): FormattedBuildInfo {
  const buildNumber =
    typeof __APP_BUILD_NUMBER__ === 'number' && Number.isFinite(__APP_BUILD_NUMBER__) && __APP_BUILD_NUMBER__ >= 0
      ? Math.floor(__APP_BUILD_NUMBER__)
      : 1;
  const version = `1.0.${buildNumber}`;
  const isoTime = typeof __APP_BUILD_TIME__ === 'string' ? __APP_BUILD_TIME__ : '';
  let formattedTime = '';

  if (isoTime) {
    const parsed = new Date(isoTime);
    if (!Number.isNaN(parsed.getTime())) {
      formattedTime = new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(parsed);
    }
  }

  return {
    version,
    buildNumber,
    buildLabel: version,
    formattedTime,
    isoTime,
  };
}
