// Generated from resources/wtc/cts-binding.schema.json, owned by pinned mutable CTS.
export default {
  "type": "object",
  "properties": {
    "lane": {
      "const": "aeonic-temporal-wtc"
    },
    "case_id": {
      "type": "string",
      "minLength": 1
    },
    "fixture": {
      "type": "object",
      "properties": {
        "steps": {
          "type": "array",
          "minItems": 1,
          "items": {
            "type": "object",
            "properties": {
              "allowReassess": {
                "type": "boolean"
              },
              "assessmentSourceAvailable": {
                "type": "boolean"
              },
              "request": {
                "type": "object"
              },
              "requestText": {
                "type": "string"
              },
              "use": {
                "type": "object",
                "properties": {
                  "assessmentFrom": {
                    "type": "string",
                    "pattern": "^(0|[1-9][0-9]*)$(?![\\s\\S])"
                  },
                  "materializationFrom": {
                    "type": "string",
                    "pattern": "^(0|[1-9][0-9]*)$(?![\\s\\S])"
                  },
                  "receiptFrom": {
                    "type": "string",
                    "pattern": "^(0|[1-9][0-9]*)$(?![\\s\\S])"
                  }
                },
                "required": [],
                "additionalProperties": false
              },
              "trust": {
                "enum": [
                  "recognized",
                  "missingReceipt",
                  "verifyBoth",
                  "verifyAssessment",
                  "unrecognized",
                  "verifyRefuses",
                  "verifyMalformed",
                  "verifyThrows"
                ]
              },
              "cache": {
                "type": "boolean"
              },
              "contextState": {
                "enum": [
                  "context",
                  "authority",
                  "zone",
                  "coverage",
                  "compatible",
                  "changedPin"
                ]
              },
              "nativeRecipe": {
                "enum": [
                  "accessor",
                  "sparseArray",
                  "cycle",
                  "scalarSubclass",
                  "crossRealmLosses",
                  "sharedDAG8",
                  "sharedDAG12",
                  "sharedDAG3"
                ]
              },
              "controls": {
                "type": "object",
                "properties": {
                  "cancelAt": {
                    "enum": [
                      "beforeQuery",
                      "afterQuery",
                      "beforePublish"
                    ]
                  },
                  "deadlineAt": {
                    "enum": [
                      "beforeQuery",
                      "afterQuery",
                      "beforePublish"
                    ]
                  }
                },
                "required": [],
                "additionalProperties": false
              }
            },
            "required": [],
            "additionalProperties": false,
            "oneOf": [
              {
                "required": [
                  "request"
                ],
                "not": {
                  "required": [
                    "requestText"
                  ]
                }
              },
              {
                "required": [
                  "requestText"
                ],
                "not": {
                  "required": [
                    "request"
                  ]
                }
              }
            ]
          }
        },
        "hostConfigurationTest": {
          "type": "boolean"
        }
      },
      "required": [
        "steps"
      ],
      "additionalProperties": false
    },
    "policy": {
      "type": "object",
      "properties": {
        "resourceLimits": {},
        "capabilities": {
          "type": "array",
          "items": {
            "enum": [
              "resolution",
              "materialization",
              "export"
            ]
          },
          "uniqueItems": true
        }
      },
      "required": [],
      "additionalProperties": false
    }
  },
  "required": [
    "lane",
    "case_id",
    "fixture",
    "policy"
  ],
  "additionalProperties": false,
  "$schema": "https://json-schema.org/draft/2020-12/schema"
};
