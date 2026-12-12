import Image from "next/image";

/** Use the supplied artwork unchanged; CSS follows explicit and system themes. */
export function BrandLogo({mark = false, className = ""}: {mark?: boolean; className?: string}) {
  return <span aria-hidden="true" className={`inline-block shrink-0 ${className}`}>
    <Image src={mark ? "/AEGIS-shield-light.svg" : "/AEGIS-logo-light.svg"} alt="" width={mark ? 100 : 350} height={112}
      className="h-full w-full object-contain dark:hidden" />
    <Image src={mark ? "/AEGIS-shield.svg" : "/AEGIS-logo-dark.svg"} alt="" width={mark ? 100 : 350} height={112}
      className="hidden h-full w-full object-contain dark:block" />
  </span>;
}
