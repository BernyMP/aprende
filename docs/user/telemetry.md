# Telemetry

aprende sends no telemetry. Traces, metrics and logs stay on the machine that runs the server
unless you export them to a receiver of your own.

## Export diagnostics to your own receiver

Set the `APRENDE_OTLP_TRACES_URL`, `APRENDE_OTLP_METRICS_URL`, or `APRENDE_OTLP_LOGS_URL`
environment variable on the machine running the server, then restart the server. Each variable
takes an OTLP HTTP endpoint such as `http://localhost:4318/v1/traces`. These variables take
precedence over previously saved endpoints. Set `APRENDE_OTLP_HEADERS` for receivers that need
authentication and `APRENDE_OTLP_PROTOCOL=http/protobuf` for receivers that do not accept JSON.
An endpoint set with standard `OTEL_EXPORTER_OTLP_*` variables takes its headers and protocol
from `OTEL_EXPORTER_OTLP_HEADERS` and `OTEL_EXPORTER_OTLP_PROTOCOL` instead.
