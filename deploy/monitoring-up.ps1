# Prometheus, Grafana, Loki and Alloy in namespace monitoring. Run k8s-up.ps1 first. Safe to re-run.
#   pwsh deploy/monitoring-up.ps1
$ErrorActionPreference = 'Stop'
$helm = 'D:\Dev\tools\bin\helm.exe'
$context = 'kind-distrohub'
$dir = "$PSScriptRoot\k8s\monitoring"

# keep kubeconfig, kubectl cache and Helm files off C:
if (-not $env:KUBECONFIG) { $env:KUBECONFIG = 'D:\Dev\kube\config' }
$env:KUBECACHEDIR = 'D:\Dev\cache\kube'
$env:HELM_CACHE_HOME = 'D:\Dev\cache\helm\cache'
$env:HELM_CONFIG_HOME = 'D:\Dev\cache\helm\config'
$env:HELM_DATA_HOME = 'D:\Dev\cache\helm\data'

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)" } }
function Invoke-Kube { kubectl --context $context @args; Assert-Ok "kubectl $args" }
# create-or-update without keeping the object's YAML on disk
function Set-KubeObject { kubectl --context $context create @args -n monitoring --dry-run=client -o yaml | kubectl --context $context apply -f -; Assert-Ok "apply $($args[0..2])" }
function Install-Chart($name, $repo, $version) {
    # a run that was cut off leaves the release "pending", and Helm then refuses to upgrade it
    if (& $helm list --pending --short --filter "^$name`$" --namespace monitoring --kube-context $context) {
        & $helm uninstall $name --namespace monitoring --kube-context $context --wait
        Assert-Ok "helm uninstall of the stuck release $name"
    }
    & $helm upgrade --install $name $name --repo $repo --version $version --namespace monitoring `
        --values "$dir\$name-values.yaml" --kube-context $context --wait --timeout 15m --hide-notes
    Assert-Ok "helm install $name"
}

Write-Step 'Namespace, Grafana login (dev values only) and dashboard'
kubectl --context $context create namespace monitoring --dry-run=client -o yaml | kubectl --context $context apply -f -
Assert-Ok 'create namespace'
Set-KubeObject secret generic grafana-admin --from-literal=admin-user=admin --from-literal=admin-password=dev-grafana-pw
Set-KubeObject configmap distrohub-dashboard "--from-file=$dir\distrohub-dashboard.json"
# the Grafana sidecar loads every ConfigMap with this label
Invoke-Kube label configmap distrohub-dashboard -n monitoring grafana_dashboard=1 --overwrite

Write-Step 'kube-prometheus-stack, Loki, Alloy (Helm)'
Install-Chart 'kube-prometheus-stack' 'https://prometheus-community.github.io/helm-charts' '96.2.2'
Install-Chart 'loki' 'https://grafana-community.github.io/helm-charts' '22.1.0'
Install-Chart 'alloy' 'https://grafana.github.io/helm-charts' '1.17.0'

Write-Step 'What to scrape and when to alert'
Invoke-Kube apply -f "$dir\monitors.yaml" -f "$dir\alerts.yaml"

Write-Step 'Done. Pods:'
Invoke-Kube get pods -n monitoring
Write-Host @'

Grafana:    kubectl port-forward -n monitoring svc/kube-prometheus-stack-grafana 3000:80
            http://localhost:3000/d/distrohub   (admin / dev-grafana-pw)
Prometheus: kubectl port-forward -n monitoring svc/kube-prometheus-stack-prometheus 9090:9090
'@
