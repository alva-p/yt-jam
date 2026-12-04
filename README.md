# yt-jam

Shared listening rooms: everyone in a room hears the same YouTube queue, in sync. One Node file, no dependencies, served on `:8095`.

```sh
docker run -d -p 8095:8095 ghcr.io/alva-p/yt-jam:main
```

CI comes from [alva-p/pipelines](https://github.com/alva-p/pipelines): `node --check`, CodeQL, gitleaks, then the image is built once, scanned with Trivy and pushed to GHCR. The [homelab](https://github.com/alva-p/homelab) pulls `:main` and rolls back if the new container is unhealthy.
