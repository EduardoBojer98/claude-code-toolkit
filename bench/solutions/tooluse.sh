jq '.server.port = 4000' config/services/api.json > t && mv t config/services/api.json
