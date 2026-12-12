export const PRODUCT_NAME = "AEGIS";
export const PRODUCT_FULL_NAME = "Adaptive Enterprise Gateway for Information Sanitization";
export const PRODUCT_TAGLINE = "Preserve the context. Protect the confidential.";

/** Logical product boundaries; these are not eleven deployed services. */
export const AEGIS_COMPONENTS = [
  {id:"core", name:"CORE", expansion:"Context-aware Orchestration and Routing Engine", status:"partial"},
  {id:"gate", name:"GATE", expansion:"Governed Access and Traffic Enforcement", status:"partial"},
  {id:"sieve", name:"SIEVE", expansion:"Sensitive Information Extraction and Validation Engine", status:"partial"},
  {id:"atlas", name:"ATLAS", expansion:"Adaptive Taxonomy and Local Analysis of Semantics", status:"planned"},
  {id:"prism", name:"PRISM", expansion:"Policy, Risk and Information Sensitivity Management", status:"partial"},
  {id:"cloak", name:"CLOAK", expansion:"Context-preserving Local Obfuscation and Abstraction Kernel", status:"partial"},
  {id:"vault", name:"VAULT", expansion:"Verified Access to Unmasking and Local Tokens", status:"planned"},
  {id:"seal", name:"SEAL", expansion:"Secure Egress Authorization Layer", status:"planned"},
  {id:"echo", name:"ECHO", expansion:"Entity-aware Contextual Handling of Outputs", status:"partial"},
  {id:"trace", name:"TRACE", expansion:"Telemetry, Reporting, Auditing and Compliance Evidence", status:"partial"},
  {id:"fuse", name:"FUSE", expansion:"Fail-closed Unified Security Enforcement", status:"partial"},
] as const;
