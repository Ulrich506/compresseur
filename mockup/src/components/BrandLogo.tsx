/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export function BrandLogo({ className = 'w-6 h-6' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="2"
        y="2"
        width="24"
        height="24"
        rx="6"
        className="fill-slate-900 dark:fill-slate-100"
      />
      <path
        d="M8.5 9.5H19.5V12.25H8.5V9.5Z"
        className="fill-white dark:fill-slate-900"
      />
      <path
        d="M10.25 14H17.75V16.5H10.25V14Z"
        className="fill-blue-400 dark:fill-blue-600"
      />
      <path
        d="M12.25 18.25H15.75V20.25H12.25V18.25Z"
        className="fill-white/80 dark:fill-slate-900/75"
      />
    </svg>
  );
}
