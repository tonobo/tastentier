{{- define "tastentier.labels" -}}
app.kubernetes.io/name: tastentier
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end }}
{{- define "tastentier.image" -}}
{{- $repo := required "image.repository must not be empty (e.g. ghcr.io/tonobo/tastentier)" .Values.image.repository -}}
{{- if .Values.image.digest -}}
{{ $repo }}:{{ .Values.image.tag }}@{{ .Values.image.digest }}
{{- else -}}
{{ $repo }}:{{ .Values.image.tag }}
{{- end -}}
{{- end }}
{{/* Fails early on inconsistent auth settings instead of shipping a pod that rejects every request. */}}
{{- define "tastentier.validateAuth" -}}
{{- $mode := .Values.auth.mode | default "" -}}
{{- if not (has $mode (list "" "oidc" "forward" "local" "dev")) -}}
{{- fail (printf "auth.mode must be one of oidc, forward, local, dev (got %q)" $mode) -}}
{{- end -}}
{{- if and (eq $mode "oidc") (not .Values.auth.oidcIssuer) -}}
{{- fail "auth.mode=oidc requires auth.oidcIssuer" -}}
{{- end -}}
{{- if and (eq $mode "forward") (not .Values.auth.forward.trustedProxies) -}}
{{- fail "auth.mode=forward requires auth.forward.trustedProxies (IPs/CIDRs of the authenticating proxy)" -}}
{{- end -}}
{{- end }}
