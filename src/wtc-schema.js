// Generated from resources/wtc/wtc-contract.schema.json; pinned by conformance/wtc-working.json.
export default {
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:aeonic-operations:temporal:wtc:contract:v1:working",
  "title": "Sun-dial portable Aeonic binding working contract",
  "description": "Closed mutable contract. Operational invariants and trusted native state require the owning source. Resource settings are trusted native configuration, not portable record numbers.",
  "$ref": "#/$defs/request",
  "$defs": {
    "uint": {
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]*)$(?![\\s\\S])"
    },
    "integer": {
      "type": "string",
      "pattern": "^(?:0|-?[1-9][0-9]*)$(?![\\s\\S])"
    },
    "local": {
      "type": "string",
      "pattern": "^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\\.[0-9]{0,8}[1-9])?$(?![\\s\\S])"
    },
    "instant": {
      "type": "string",
      "pattern": "^(?!0000)[0-9]{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12][0-9]|3[01])T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9](?:\\.[0-9]{0,8}[1-9])?Z$(?![\\s\\S])"
    },
    "date": {
      "type": "string",
      "pattern": "^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\\s\\S])"
    },
    "scale": {
      "type": "string",
      "pattern": "^[0-9]$(?![\\s\\S])"
    },
    "claim": {
      "type": "object",
      "properties": {
        "datatype": {
          "const": "wtc"
        },
        "text": {
          "type": "string"
        }
      },
      "required": [
        "datatype",
        "text"
      ],
      "additionalProperties": false
    },
    "authority": {
      "type": "object",
      "properties": {
        "provider": {
          "type": "string"
        },
        "release": {
          "type": "string"
        },
        "sha256": {
          "type": "string",
          "pattern": "^[0-9a-f]{64}$(?![\\s\\S])"
        },
        "coverage": {
          "type": "object",
          "properties": {
            "from": {
              "$ref": "#/$defs/date"
            },
            "untilExclusive": {
              "oneOf": [
                {
                  "$ref": "#/$defs/date"
                },
                {
                  "const": "10000-01-01"
                }
              ]
            }
          },
          "required": [
            "from",
            "untilExclusive"
          ],
          "additionalProperties": false
        }
      },
      "required": [
        "provider",
        "release",
        "sha256",
        "coverage"
      ],
      "additionalProperties": false
    },
    "policies": {
      "type": "object",
      "properties": {
        "conflictAuthority": {
          "enum": [
            "reject",
            "temporal",
            "reference",
            "preserve"
          ]
        },
        "disambiguation": {
          "enum": [
            "preserve",
            "earlier",
            "later",
            "reject"
          ]
        },
        "gapPolicy": {
          "const": "preserveClaim"
        }
      },
      "required": [
        "conflictAuthority",
        "disambiguation",
        "gapPolicy"
      ],
      "additionalProperties": false
    },
    "candidate": {
      "type": "object",
      "properties": {
        "instant": {
          "$ref": "#/$defs/instant"
        },
        "offsetSeconds": {
          "$ref": "#/$defs/integer"
        }
      },
      "required": [
        "instant",
        "offsetSeconds"
      ],
      "additionalProperties": false
    },
    "projection": {
      "type": "object",
      "properties": {
        "local": {
          "$ref": "#/$defs/local"
        },
        "offsetSeconds": {
          "$ref": "#/$defs/integer"
        },
        "zone": {
          "type": "string"
        }
      },
      "required": [
        "local",
        "offsetSeconds",
        "zone"
      ],
      "additionalProperties": false
    },
    "diagnostic": {
      "type": "object",
      "properties": {
        "reason": {
          "type": "string"
        },
        "scope": {
          "enum": [
            "claim",
            "authority",
            "mapping",
            "selection",
            "projection",
            "materialization",
            "export"
          ]
        }
      },
      "required": [
        "reason",
        "scope"
      ],
      "additionalProperties": false
    },
    "mapping": {
      "type": "object",
      "properties": {
        "cardinality": {
          "enum": [
            "zero",
            "one",
            "many",
            "unresolved"
          ]
        },
        "candidates": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/candidate"
          }
        },
        "omittedOutOfRange": {
          "$ref": "#/$defs/uint"
        }
      },
      "required": [
        "cardinality",
        "candidates",
        "omittedOutOfRange"
      ],
      "additionalProperties": false
    },
    "selection": {
      "type": "object",
      "properties": {
        "instant": {
          "$ref": "#/$defs/instant"
        },
        "offsetSeconds": {
          "$ref": "#/$defs/integer"
        },
        "origin": {
          "enum": [
            "intrinsic",
            "zoneCandidate"
          ]
        }
      },
      "required": [
        "instant",
        "offsetSeconds",
        "origin"
      ],
      "additionalProperties": false
    },
    "assessment": {
      "type": "object",
      "properties": {
        "record": {
          "const": "assessment.v1"
        },
        "claim": {
          "$ref": "#/$defs/claim"
        },
        "profile": {
          "const": "aeon.wtc.zone-resolution.v1"
        },
        "profileStatus": {
          "enum": [
            "admitted",
            "rejected"
          ]
        },
        "authorityAssessment": {
          "enum": [
            "confirmed",
            "contradicted",
            "unresolved"
          ]
        },
        "authority": {
          "oneOf": [
            {
              "$ref": "#/$defs/authority"
            },
            {
              "type": "null"
            }
          ]
        },
        "canonicalZone": {
          "oneOf": [
            {
              "type": "string"
            },
            {
              "type": "null"
            }
          ]
        },
        "zoneMapping": {
          "oneOf": [
            {
              "$ref": "#/$defs/mapping"
            },
            {
              "type": "null"
            }
          ]
        },
        "offsetAgreement": {
          "oneOf": [
            {
              "enum": [
                "matching",
                "nonmatching",
                "absent",
                "unknown",
                "notApplicable"
              ]
            },
            {
              "type": "null"
            }
          ]
        },
        "disposition": {
          "enum": [
            "selected",
            "preserved",
            "rejected",
            "unresolved"
          ]
        },
        "intrinsicInstant": {
          "oneOf": [
            {
              "$ref": "#/$defs/instant"
            },
            {
              "type": "null"
            }
          ]
        },
        "selected": {
          "oneOf": [
            {
              "$ref": "#/$defs/selection"
            },
            {
              "type": "null"
            }
          ]
        },
        "projection": {
          "oneOf": [
            {
              "$ref": "#/$defs/projection"
            },
            {
              "type": "null"
            }
          ]
        },
        "effectivePolicies": {
          "$ref": "#/$defs/policies"
        },
        "intrinsicDisposition": {
          "enum": [
            "retained",
            "disregardedByReference",
            "absent"
          ]
        },
        "diagnostics": {
          "type": "array",
          "items": {
            "$ref": "#/$defs/diagnostic"
          }
        },
        "clockInterpretation": {
          "type": "string",
          "minLength": 1
        }
      },
      "required": [
        "record",
        "claim",
        "profile",
        "profileStatus",
        "authorityAssessment",
        "authority",
        "canonicalZone",
        "zoneMapping",
        "offsetAgreement",
        "disposition",
        "intrinsicInstant",
        "selected",
        "projection",
        "effectivePolicies",
        "intrinsicDisposition",
        "diagnostics",
        "clockInterpretation"
      ],
      "additionalProperties": false
    },
    "temporalTarget": {
      "type": "object",
      "properties": {
        "kind": {
          "const": "temporal"
        },
        "datatype": {
          "enum": [
            "wtc",
            "datetime"
          ]
        },
        "text": {
          "type": "string"
        },
        "authority": {
          "oneOf": [
            {
              "$ref": "#/$defs/authority"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "kind",
        "datatype",
        "text",
        "authority"
      ],
      "additionalProperties": false
    },
    "nullTarget": {
      "type": "object",
      "properties": {
        "kind": {
          "const": "typedNull"
        },
        "datatype": {
          "const": "null"
        },
        "of": {
          "enum": [
            "datetime",
            "wtc"
          ]
        },
        "reason": {
          "type": "string"
        },
        "authority": {
          "oneOf": [
            {
              "$ref": "#/$defs/authority"
            },
            {
              "type": "null"
            }
          ]
        }
      },
      "required": [
        "kind",
        "datatype",
        "of",
        "reason",
        "authority"
      ],
      "additionalProperties": false
    },
    "target": {
      "oneOf": [
        {
          "$ref": "#/$defs/temporalTarget"
        },
        {
          "$ref": "#/$defs/nullTarget"
        }
      ]
    },
    "losses": {
      "type": "array",
      "items": {
        "enum": [
          "authoredOffset",
          "authoredZone",
          "authorityProvenance"
        ]
      },
      "uniqueItems": true
    },
    "outputPolicy": {
      "oneOf": [
        {
          "type": "object",
          "properties": {
            "action": {
              "enum": [
                "preserveClaim",
                "reject"
              ]
            }
          },
          "required": [
            "action"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "action": {
              "const": "null"
            },
            "nullType": {
              "enum": [
                "datetime",
                "wtc"
              ]
            },
            "reason": {
              "type": "string"
            }
          },
          "required": [
            "action",
            "nullType",
            "reason"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "action": {
              "enum": [
                "previousValid",
                "nextValid"
              ]
            },
            "fractionScale": {
              "$ref": "#/$defs/scale"
            }
          },
          "required": [
            "action",
            "fractionScale"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "mode": {
              "enum": [
                "preserve",
                "omit-offset",
                "omit-zone",
                "omit-provenance"
              ]
            },
            "spelling": {
              "const": "preserve"
            },
            "fractionScale": {
              "const": "authored"
            }
          },
          "required": [
            "mode",
            "spelling",
            "fractionScale"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "mode": {
              "const": "resolved-wtc"
            },
            "spelling": {
              "const": "canonical"
            },
            "fractionScale": {
              "oneOf": [
                {
                  "const": "minimal"
                },
                {
                  "$ref": "#/$defs/scale"
                }
              ]
            }
          },
          "required": [
            "mode",
            "spelling",
            "fractionScale"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "mode": {
              "const": "preserve-null"
            }
          },
          "required": [
            "mode"
          ],
          "additionalProperties": false
        }
      ]
    },
    "materialization": {
      "type": "object",
      "properties": {
        "record": {
          "const": "materialization.v1"
        },
        "assessment": {
          "$ref": "#/$defs/assessment"
        },
        "target": {
          "$ref": "#/$defs/target"
        },
        "outputPolicy": {
          "oneOf": [
            {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "preserveClaim",
                    "reject"
                  ]
                }
              },
              "required": [
                "action"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "action": {
                  "const": "null"
                },
                "nullType": {
                  "enum": [
                    "datetime",
                    "wtc"
                  ]
                },
                "reason": {
                  "type": "string"
                }
              },
              "required": [
                "action",
                "nullType",
                "reason"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "previousValid",
                    "nextValid"
                  ]
                },
                "fractionScale": {
                  "$ref": "#/$defs/scale"
                }
              },
              "required": [
                "action",
                "fractionScale"
              ],
              "additionalProperties": false
            }
          ]
        },
        "transformations": {
          "type": "array",
          "items": {
            "enum": [
              "previousValid",
              "nextValid",
              "typedNull"
            ]
          }
        },
        "losses": {
          "$ref": "#/$defs/losses"
        }
      },
      "required": [
        "record",
        "assessment",
        "target",
        "outputPolicy",
        "transformations",
        "losses"
      ],
      "additionalProperties": false
    },
    "work": {
      "type": "object",
      "properties": {
        "authority": {
          "$ref": "#/$defs/uint"
        },
        "verification": {
          "$ref": "#/$defs/uint"
        },
        "providerCallbacks": {
          "$ref": "#/$defs/uint"
        },
        "verifierCallbacks": {
          "$ref": "#/$defs/uint"
        }
      },
      "required": [
        "authority",
        "verification",
        "providerCallbacks",
        "verifierCallbacks"
      ],
      "additionalProperties": false
    },
    "policyOverrides": {
      "type": "object",
      "properties": {
        "conflictAuthority": {
          "enum": [
            "reject",
            "temporal",
            "reference",
            "preserve"
          ]
        },
        "disambiguation": {
          "enum": [
            "preserve",
            "earlier",
            "later",
            "reject"
          ]
        }
      },
      "required": [],
      "additionalProperties": false
    },
    "resolveRequest": {
      "type": "object",
      "properties": {
        "binding": {
          "const": "aeonic.operations.temporal.wtc.v1"
        },
        "profile": {
          "const": "aeon.wtc.zone-resolution.v1"
        },
        "operation": {
          "const": "resolve"
        },
        "input": {
          "type": "object",
          "properties": {
            "claim": {
              "$ref": "#/$defs/claim"
            }
          },
          "required": [
            "claim"
          ],
          "additionalProperties": false
        },
        "policies": {
          "$ref": "#/$defs/policyOverrides"
        }
      },
      "required": [
        "binding",
        "profile",
        "operation",
        "input"
      ],
      "additionalProperties": false
    },
    "gapRequest": {
      "type": "object",
      "properties": {
        "binding": {
          "const": "aeonic.operations.temporal.wtc.v1"
        },
        "profile": {
          "const": "aeon.wtc.zone-resolution.v1"
        },
        "operation": {
          "const": "materializeGap"
        },
        "input": {
          "type": "object",
          "properties": {
            "assessment": {
              "$ref": "#/$defs/assessment"
            }
          },
          "required": [
            "assessment"
          ],
          "additionalProperties": false
        },
        "outputPolicy": {
          "oneOf": [
            {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "preserveClaim",
                    "reject"
                  ]
                }
              },
              "required": [
                "action"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "action": {
                  "const": "null"
                },
                "nullType": {
                  "enum": [
                    "datetime",
                    "wtc"
                  ]
                },
                "reason": {
                  "type": "string"
                }
              },
              "required": [
                "action",
                "nullType",
                "reason"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "action": {
                  "enum": [
                    "previousValid",
                    "nextValid"
                  ]
                },
                "fractionScale": {
                  "$ref": "#/$defs/scale"
                }
              },
              "required": [
                "action",
                "fractionScale"
              ],
              "additionalProperties": false
            }
          ]
        }
      },
      "required": [
        "binding",
        "profile",
        "operation",
        "input",
        "outputPolicy"
      ],
      "additionalProperties": false
    },
    "exportRequest": {
      "type": "object",
      "properties": {
        "binding": {
          "const": "aeonic.operations.temporal.wtc.v1"
        },
        "profile": {
          "const": "aeon.wtc.zone-resolution.v1"
        },
        "operation": {
          "const": "export"
        },
        "input": {
          "oneOf": [
            {
              "type": "object",
              "properties": {
                "assessment": {
                  "$ref": "#/$defs/assessment"
                }
              },
              "required": [
                "assessment"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "materialization": {
                  "$ref": "#/$defs/materialization"
                }
              },
              "required": [
                "materialization"
              ],
              "additionalProperties": false
            }
          ]
        },
        "outputPolicy": {
          "oneOf": [
            {
              "type": "object",
              "properties": {
                "mode": {
                  "enum": [
                    "preserve",
                    "omit-offset",
                    "omit-zone",
                    "omit-provenance"
                  ]
                },
                "spelling": {
                  "const": "preserve"
                },
                "fractionScale": {
                  "const": "authored"
                }
              },
              "required": [
                "mode",
                "spelling",
                "fractionScale"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "mode": {
                  "const": "resolved-wtc"
                },
                "spelling": {
                  "const": "canonical"
                },
                "fractionScale": {
                  "oneOf": [
                    {
                      "const": "minimal"
                    },
                    {
                      "$ref": "#/$defs/scale"
                    }
                  ]
                }
              },
              "required": [
                "mode",
                "spelling",
                "fractionScale"
              ],
              "additionalProperties": false
            },
            {
              "type": "object",
              "properties": {
                "mode": {
                  "const": "preserve-null"
                }
              },
              "required": [
                "mode"
              ],
              "additionalProperties": false
            }
          ]
        },
        "permittedLosses": {
          "$ref": "#/$defs/losses"
        }
      },
      "required": [
        "binding",
        "profile",
        "operation",
        "input",
        "outputPolicy"
      ],
      "additionalProperties": false
    },
    "request": {
      "oneOf": [
        {
          "$ref": "#/$defs/resolveRequest"
        },
        {
          "$ref": "#/$defs/gapRequest"
        },
        {
          "$ref": "#/$defs/exportRequest"
        }
      ]
    },
    "failureReason": {
      "enum": [
        "invalid_request",
        "unsupported_operation",
        "unsupported_binding",
        "unsupported_profile",
        "unsupported_capability",
        "invalid_policy",
        "invalid_operand",
        "resource_limit",
        "assessment_context_mismatch",
        "materialization_authorization_required",
        "malformed_adapter_output",
        "callback_failure",
        "cancelled",
        "deadline_exceeded",
        "loss_not_authorized",
        "unrepresentable_result",
        "confirmed_zone_gap_required",
        "zone_gap",
        "ambiguous_gap_boundary",
        "authority_unavailable",
        "zone_unavailable",
        "authority_outside_coverage",
        "target_year_out_of_range",
        "target_offset_precision_loss",
        "target_precision_loss",
        "unresolved_export"
      ]
    },
    "failure": {
      "type": "object",
      "properties": {
        "outcome": {
          "const": "failure"
        },
        "reason": {
          "$ref": "#/$defs/failureReason"
        },
        "stage": {
          "enum": [
            "admission",
            "shape",
            "policy",
            "input",
            "trust",
            "eligibility",
            "query",
            "output",
            "publication"
          ]
        },
        "location": {
          "enum": [
            "root",
            "claim",
            "assessment",
            "receipt",
            "policy",
            "authorityResponse",
            "verificationInput",
            "verificationResponse",
            "target",
            "controls"
          ]
        },
        "work": {
          "$ref": "#/$defs/work"
        }
      },
      "required": [
        "outcome",
        "reason",
        "stage",
        "location",
        "work"
      ],
      "additionalProperties": false
    },
    "assessmentResult": {
      "type": "object",
      "properties": {
        "outcome": {
          "const": "assessment"
        },
        "assessment": {
          "$ref": "#/$defs/assessment"
        },
        "work": {
          "$ref": "#/$defs/work"
        }
      },
      "required": [
        "outcome",
        "assessment",
        "work"
      ],
      "additionalProperties": false
    },
    "valueResult": {
      "type": "object",
      "properties": {
        "outcome": {
          "const": "value"
        },
        "assessment": {
          "$ref": "#/$defs/assessment"
        },
        "target": {
          "$ref": "#/$defs/target"
        },
        "outputPolicy": {
          "$ref": "#/$defs/outputPolicy"
        },
        "transformations": {
          "type": "array",
          "items": {
            "enum": [
              "previousValid",
              "nextValid",
              "typedNull"
            ]
          }
        },
        "losses": {
          "$ref": "#/$defs/losses"
        },
        "work": {
          "$ref": "#/$defs/work"
        }
      },
      "required": [
        "outcome",
        "assessment",
        "target",
        "outputPolicy",
        "transformations",
        "losses",
        "work"
      ],
      "additionalProperties": false
    },
    "result": {
      "oneOf": [
        {
          "$ref": "#/$defs/assessmentResult"
        },
        {
          "$ref": "#/$defs/valueResult"
        },
        {
          "$ref": "#/$defs/failure"
        }
      ]
    },
    "resourceLimits": {
      "type": "object",
      "properties": {
        "rawInputBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "logicalRequestBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "depth": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "nodes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "textBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "assessmentBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "candidatesPerQuery": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "candidatesTotal": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "authorityResponseBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "authorityResponseBytesTotal": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "authorityWork": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "verificationWork": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "verificationInputBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "verificationInputBytesTotal": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "verificationResponseBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "verificationResponseBytesTotal": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "resultBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        },
        "rawOutputBytes": {
          "type": "integer",
          "minimum": 0,
          "maximum": 2147483647
        }
      },
      "required": [],
      "additionalProperties": false
    },
    "providerResponse": {
      "oneOf": [
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "mapping"
            },
            "status": {
              "const": "ok"
            },
            "mapping": {
              "$ref": "#/$defs/mapping"
            },
            "omittedOffsets": {
              "type": "array",
              "items": {
                "$ref": "#/$defs/integer"
              },
              "uniqueItems": true
            }
          },
          "required": [
            "kind",
            "status",
            "mapping",
            "omittedOffsets"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "projection"
            },
            "status": {
              "const": "ok"
            },
            "projection": {
              "$ref": "#/$defs/projection"
            }
          },
          "required": [
            "kind",
            "status",
            "projection"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "gapBounds"
            },
            "status": {
              "const": "ok"
            },
            "start": {
              "$ref": "#/$defs/local"
            },
            "end": {
              "$ref": "#/$defs/local"
            }
          },
          "required": [
            "kind",
            "status",
            "start",
            "end"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "enum": [
                "mapping",
                "projection",
                "gapBounds"
              ]
            },
            "status": {
              "enum": [
                "authority_unavailable",
                "zone_unavailable",
                "authority_outside_coverage",
                "target_year_out_of_range"
              ]
            }
          },
          "required": [
            "kind",
            "status"
          ],
          "additionalProperties": false
        }
      ]
    },
    "verificationResponse": {
      "type": "object",
      "properties": {
        "accepted": {
          "type": "boolean"
        },
        "evidence": {
          "type": "string"
        }
      },
      "required": [
        "accepted",
        "evidence"
      ],
      "additionalProperties": false
    },
    "providerRequest": {
      "oneOf": [
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "mapping"
            },
            "zone": {
              "type": "string",
              "minLength": 1
            },
            "authority": {
              "$ref": "#/$defs/authority"
            },
            "local": {
              "$ref": "#/$defs/local"
            }
          },
          "required": [
            "kind",
            "zone",
            "authority",
            "local"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "projection"
            },
            "zone": {
              "type": "string",
              "minLength": 1
            },
            "authority": {
              "$ref": "#/$defs/authority"
            },
            "instant": {
              "$ref": "#/$defs/instant"
            }
          },
          "required": [
            "kind",
            "zone",
            "authority",
            "instant"
          ],
          "additionalProperties": false
        },
        {
          "type": "object",
          "properties": {
            "kind": {
              "const": "gapBounds"
            },
            "zone": {
              "type": "string",
              "minLength": 1
            },
            "authority": {
              "$ref": "#/$defs/authority"
            },
            "local": {
              "$ref": "#/$defs/local"
            }
          },
          "required": [
            "kind",
            "zone",
            "authority",
            "local"
          ],
          "additionalProperties": false
        }
      ]
    },
    "assessmentVerificationInput": {
      "type": "object",
      "properties": {
        "kind": {
          "const": "assessment"
        },
        "record": {
          "oneOf": [
            {
              "$ref": "#/$defs/assessment"
            },
            {
              "$ref": "#/$defs/materialization"
            }
          ]
        },
        "evidence": {
          "type": "string"
        }
      },
      "required": [
        "kind",
        "record",
        "evidence"
      ],
      "additionalProperties": false
    },
    "receiptVerificationInput": {
      "type": "object",
      "properties": {
        "kind": {
          "const": "receipt"
        },
        "materialization": {
          "$ref": "#/$defs/materialization"
        },
        "evidence": {
          "type": "string"
        }
      },
      "required": [
        "kind",
        "materialization",
        "evidence"
      ],
      "additionalProperties": false
    }
  }
};
