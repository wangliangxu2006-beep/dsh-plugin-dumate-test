from fastapi import APIRouter, FastAPI

app = FastAPI()
router = APIRouter(prefix='/api/v1')


@router.get('/orders')
def list_orders():
    return []


@router.post('/orders/{id}/cancel')
def cancel_order(id: int):
    return {'ok': True}


@router.patch('/orders/{id}')
def update_order(id: int):
    return {'ok': True}


@app.get('/health')
def health():
    return {'ok': True}
